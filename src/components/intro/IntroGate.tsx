'use client';

import React, { useCallback, useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from 'react';
import { Volume2, VolumeX } from 'lucide-react';
import { MinasTcheLogo } from '@/components/brand/MinasTcheLogo';
import {
  fetchIntroAudioBuffer,
  INTRO_IMPACT_TO_READY_MS,
  INTRO_MAX_LOADING_MS,
  INTRO_MIN_LOADING_MS,
  INTRO_READY_PAUSE_MS,
  INTRO_REDUCED_FADE_MS,
  INTRO_REVEAL_DURATION_MS,
  INTRO_SOUND_STORAGE_KEY,
  IntroPhase,
  markIntroSeen,
  playIntroSizzle,
  preloadAndDecodePoster,
  readInitialShouldSkipIntro,
  readIntroSoundPreference,
  setDocumentIntroState,
  stopIntroSizzle,
  unlockAndDecodeIntroAudio,
  waitForFontsReady,
  writeIntroSoundPreference,
} from '@/lib/intro';

const STEAM_WISPS = [
  {
    id: 'wisp-1',
    leftClass: 'left-[39%]',
    d: 'M12 74 C6 58, 18 42, 10 26 C5 15, 14 7, 11 2',
  },
  {
    id: 'wisp-2',
    leftClass: 'left-[46%]',
    d: 'M11 74 C17 56, 6 40, 14 23 C18 13, 9 6, 12 2',
  },
  {
    id: 'wisp-3',
    leftClass: 'left-[53%]',
    d: 'M13 74 C7 55, 18 39, 9 21 C5 12, 15 6, 12 2',
  },
  {
    id: 'wisp-4',
    leftClass: 'left-[60%]',
    d: 'M12 74 C18 58, 7 41, 15 25 C19 14, 10 7, 13 2',
  },
] as const;

const SOUND_CHANGE_EVENT = 'minas-tche:intro-sound-change';
const EASE_OUT = 'cubic-bezier(0.23, 1, 0.32, 1)';
const EASE_IN_OUT = 'cubic-bezier(0.77, 0, 0.175, 1)';

function subscribeNoop(): () => void {
  return () => {};
}

function getServerInitialSkip(): boolean {
  return false;
}

function subscribeSound(onStoreChange: () => void): () => void {
  if (typeof window === 'undefined') return () => {};
  const onStorage = (event: StorageEvent) => {
    if (event.key === INTRO_SOUND_STORAGE_KEY || event.key === null) {
      onStoreChange();
    }
  };
  window.addEventListener(SOUND_CHANGE_EVENT, onStoreChange);
  window.addEventListener('storage', onStorage);
  return () => {
    window.removeEventListener(SOUND_CHANGE_EVENT, onStoreChange);
    window.removeEventListener('storage', onStorage);
  };
}

function getClientSoundSnapshot(): boolean {
  return readIntroSoundPreference();
}

function getServerSoundSnapshot(): boolean {
  return true;
}

function easeOutProgress(t: number): number {
  return 1 - Math.pow(1 - Math.min(1, Math.max(0, t)), 1.45);
}

function readRingAngleDeg(ringAnim: Animation | null): number {
  if (!ringAnim) return 0;
  try {
    const timing = ringAnim.effect?.getComputedTiming();
    if (typeof timing?.progress === 'number' && Number.isFinite(timing.progress)) {
      return (((timing.progress % 1) + 1) % 1) * 360;
    }
  } catch {
    // Ignora caso o efeito ainda não tenha timeline ativa.
  }
  return 0;
}

interface IntroGateProps {
  phase: IntroPhase;
  onPhaseChange: (next: IntroPhase) => void;
  onComplete: () => void;
}

export function IntroGate({ phase, onPhaseChange, onComplete }: IntroGateProps) {
  const soundEnabled = useSyncExternalStore(
    subscribeSound,
    getClientSoundSnapshot,
    getServerSoundSnapshot
  );

  const [enterFading, setEnterFading] = useState(false);
  const [skipVisible, setSkipVisible] = useState(false);
  const [liveAnnouncement, setLiveAnnouncement] = useState('');

  const gateRef = useRef<HTMLDivElement>(null);
  const redLayerRef = useRef<HTMLDivElement>(null);
  const logoWrapRef = useRef<HTMLDivElement>(null);
  const ringRef = useRef<SVGGElement>(null);
  const monogramPathRef = useRef<SVGPathElement>(null);
  const enterButtonRef = useRef<HTMLButtonElement>(null);
  const skipButtonRef = useRef<HTMLButtonElement>(null);
  const steamRefs = useRef<Array<HTMLDivElement | null>>([]);

  const spinAnimRef = useRef<Animation | null>(null);
  const pulseAnimRef = useRef<Animation | null>(null);
  const activeWaapiRef = useRef<Animation[]>([]);
  const rafIdRef = useRef<number | null>(null);
  const timersRef = useRef<number[]>([]);
  const rawAudioPromiseRef = useRef<Promise<ArrayBuffer | null> | null>(null);
  const decodedAudioRef = useRef<AudioBuffer | null>(null);
  const soundEnabledRef = useRef(soundEnabled);
  const monogramLenRef = useRef<number>(1400);
  const finishedRef = useRef(false);
  const phaseRef = useRef<IntroPhase>(phase);

  useEffect(() => {
    soundEnabledRef.current = soundEnabled;
  }, [soundEnabled]);

  useEffect(() => {
    phaseRef.current = phase;
  }, [phase]);

  const registerTimer = useCallback((fn: () => void, ms: number) => {
    const id = window.setTimeout(fn, ms);
    timersRef.current.push(id);
    return id;
  }, []);

  const clearAllTimersAndAnimations = useCallback(() => {
    if (rafIdRef.current !== null) {
      window.cancelAnimationFrame(rafIdRef.current);
      rafIdRef.current = null;
    }
    timersRef.current.forEach((id) => window.clearTimeout(id));
    timersRef.current = [];

    if (pulseAnimRef.current) {
      try {
        pulseAnimRef.current.cancel();
      } catch {
        // Ignora.
      }
      pulseAnimRef.current = null;
    }

    if (spinAnimRef.current) {
      try {
        spinAnimRef.current.cancel();
      } catch {
        // Ignora.
      }
      spinAnimRef.current = null;
    }

    activeWaapiRef.current.forEach((anim) => {
      try {
        anim.cancel();
      } catch {
        // Ignora.
      }
    });
    activeWaapiRef.current = [];
  }, []);

  const getLogoCenterOrigin = useCallback((): { cx: number; cy: number; maxRadius: number } => {
    const gate = gateRef.current;
    const logo = logoWrapRef.current;
    const vw = typeof window !== 'undefined' ? window.innerWidth : 1440;
    const vh = typeof window !== 'undefined' ? window.innerHeight : 900;
    if (!gate || !logo) {
      const cx = vw / 2;
      const cy = vh / 2;
      return { cx, cy, maxRadius: Math.ceil(Math.hypot(cx, cy)) + 4 };
    }
    const gateRect = gate.getBoundingClientRect();
    const logoRect = logo.getBoundingClientRect();
    const cx = Math.round(logoRect.left - gateRect.left + logoRect.width / 2);
    const cy = Math.round(logoRect.top - gateRect.top + logoRect.height / 2);
    const maxRx = Math.max(cx, gateRect.width - cx);
    const maxRy = Math.max(cy, gateRect.height - cy);
    return {
      cx,
      cy,
      maxRadius: Math.ceil(Math.hypot(maxRx, maxRy)) + 4,
    };
  }, []);

  // Pré-busca do MP3 + setup inicial do anel (30s/volta) e medida do traço MT.
  useEffect(() => {
    const abortController = new AbortController();
    rawAudioPromiseRef.current = fetchIntroAudioBuffer(abortController.signal);

    const monoPath = monogramPathRef.current;
    if (monoPath) {
      try {
        const len = Math.ceil(monoPath.getTotalLength());
        monogramLenRef.current = len;
        monoPath.style.strokeDasharray = `${len + 1}`;
        monoPath.style.strokeDashoffset = '0';
      } catch {
        // Fallback seguro se getTotalLength não estiver disponível.
      }
    }

    const media = window.matchMedia('(prefers-reduced-motion: reduce)');
    const startSlowSpin = () => {
      if (media.matches || phaseRef.current !== 'porta') return;
      const ringEl = ringRef.current;
      if (!ringEl || typeof ringEl.animate !== 'function') return;
      if (spinAnimRef.current) return;
      spinAnimRef.current = ringEl.animate(
        [{ transform: 'rotate(0deg)' }, { transform: 'rotate(360deg)' }],
        {
          duration: 30000,
          iterations: Infinity,
          easing: 'linear',
        }
      );
    };

    const handleMotionChange = () => {
      if (media.matches && spinAnimRef.current) {
        try {
          spinAnimRef.current.cancel();
        } catch {
          // Ignora.
        }
        spinAnimRef.current = null;
      } else if (!media.matches && phaseRef.current === 'porta') {
        startSlowSpin();
      }
    };

    startSlowSpin();
    media.addEventListener('change', handleMotionChange);

    // Foco inicial no botão Entrar (sem rolar o painel por trás).
    const focusRaf = window.requestAnimationFrame(() => {
      enterButtonRef.current?.focus({ preventScroll: true });
    });

    return () => {
      window.cancelAnimationFrame(focusRaf);
      media.removeEventListener('change', handleMotionChange);
      abortController.abort();
      clearAllTimersAndAnimations();
      stopIntroSizzle();
    };
  }, [clearAllTimersAndAnimations]);

  const finishSequence = useCallback(() => {
    if (finishedRef.current) return;
    finishedRef.current = true;
    // Oculta a camada antes de cancelar as animações WAAPI, evitando flash de 1 frame antes do unmount.
    const gateEl = gateRef.current;
    if (gateEl) {
      gateEl.style.visibility = 'hidden';
      gateEl.style.opacity = '0';
    }
    clearAllTimersAndAnimations();
    markIntroSeen();
    setDocumentIntroState('fim');
    onComplete();
  }, [clearAllTimersAndAnimations, onComplete]);

  const handleToggleSound = () => {
    const next = !soundEnabled;
    writeIntroSoundPreference(next);
    if (!next) {
      stopIntroSizzle();
    }
    window.dispatchEvent(new Event(SOUND_CHANGE_EVENT));
  };

  const handleSkip = useCallback(() => {
    if (
      finishedRef.current ||
      phaseRef.current === 'revelando' ||
      phaseRef.current === 'fim'
    ) {
      return;
    }
    finishedRef.current = true;
    clearAllTimersAndAnimations();
    stopIntroSizzle();
    markIntroSeen();
    setSkipVisible(false);
    setDocumentIntroState('revelando');
    onPhaseChange('revelando');
    setLiveAnnouncement('Painel pronto');

    const gateEl = gateRef.current;
    const prefersReduced =
      typeof window !== 'undefined' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    if (!gateEl || typeof gateEl.animate !== 'function' || prefersReduced) {
      if (gateEl) {
        gateEl.style.visibility = 'hidden';
        gateEl.style.opacity = '0';
      }
      setDocumentIntroState('fim');
      onComplete();
      return;
    }

    const fadeOut = gateEl.animate([{ opacity: 1 }, { opacity: 0 }], {
      duration: 180,
      easing: EASE_OUT,
      fill: 'forwards',
    });
    activeWaapiRef.current.push(fadeOut);
    fadeOut.onfinish = () => {
      gateEl.style.visibility = 'hidden';
      gateEl.style.opacity = '0';
      setDocumentIntroState('fim');
      onComplete();
    };
  }, [clearAllTimersAndAnimations, onComplete, onPhaseChange]);

  // Esc pula durante carregamento ou espera.
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      if (phaseRef.current === 'carregando' || phaseRef.current === 'aguardando') {
        event.preventDefault();
        handleSkip();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [handleSkip]);

  const startImpactSequence = useCallback(() => {
    if (finishedRef.current) return;
    if (rafIdRef.current !== null) {
      window.cancelAnimationFrame(rafIdRef.current);
      rafIdRef.current = null;
    }
    if (pulseAnimRef.current) {
      try {
        pulseAnimRef.current.cancel();
      } catch {
        // Ignora.
      }
      pulseAnimRef.current = null;
    }

    setSkipVisible(false);
    onPhaseChange('impacto');

    const { cx, cy, maxRadius } = getLogoCenterOrigin();

    // 1) Som de chiado exatamente no mesmo frame da inversão de cores.
    if (soundEnabledRef.current && decodedAudioRef.current) {
      playIntroSizzle(decodedAudioRef.current);
    }

    // 2) MT se enche de #232323 em 120 ms e o stroke some.
    const monoPath = monogramPathRef.current;
    if (monoPath) {
      monoPath.style.strokeDashoffset = '0';
      monoPath.style.opacity = '1';
      if (typeof monoPath.animate === 'function') {
        const fillAnim = monoPath.animate(
          [
            { fill: 'rgba(35, 35, 35, 0)', strokeOpacity: 1 },
            { fill: '#232323', strokeOpacity: 0 },
          ],
          {
            duration: 120,
            easing: EASE_OUT,
            fill: 'forwards',
          }
        );
        activeWaapiRef.current.push(fillAnim);
      } else {
        monoPath.style.fill = '#232323';
        monoPath.style.strokeOpacity = '0';
      }
    }

    // 3) Círculo vermelho #D84B37 se expande do centro da logo até o canto mais distante (420 ms, --ease-out).
    const redLayer = redLayerRef.current;
    if (redLayer && typeof redLayer.animate === 'function') {
      const expandAnim = redLayer.animate(
        [
          { clipPath: `circle(0px at ${cx}px ${cy}px)` },
          { clipPath: `circle(${maxRadius}px at ${cx}px ${cy}px)` },
        ],
        {
          duration: 420,
          easing: EASE_OUT,
          fill: 'forwards',
        }
      );
      activeWaapiRef.current.push(expandAnim);
    }

    // 4) Logo faz scale 1 -> 1.04 -> 1 em 180 ms.
    const logoWrap = logoWrapRef.current;
    if (logoWrap && typeof logoWrap.animate === 'function') {
      const punchAnim = logoWrap.animate(
        [
          { transform: 'scale(1)' },
          { transform: 'scale(1.04)', offset: 0.45 },
          { transform: 'scale(1)' },
        ],
        {
          duration: 180,
          easing: EASE_OUT,
        }
      );
      activeWaapiRef.current.push(punchAnim);
    }

    // 5) 4 fios de vapor creme sobem do topo do MT (900 ms, 70 ms entre um e outro).
    steamRefs.current.forEach((wispEl, idx) => {
      if (!wispEl || typeof wispEl.animate !== 'function') return;
      const wispAnim = wispEl.animate(
        [
          { transform: 'translateY(0px) scaleX(1)', opacity: 0 },
          { transform: 'translateY(-18px) scaleX(1.08)', opacity: 0.7, offset: 0.24 },
          { transform: 'translateY(-70px) scaleX(1.3)', opacity: 0 },
        ],
        {
          duration: 900,
          delay: idx * 70,
          easing: EASE_OUT,
          fill: 'both',
        }
      );
      activeWaapiRef.current.push(wispAnim);
    });

    // 6) Anel troca de creme para #232323 em 200 ms e desacelera até parar em 0° (700 ms).
    const ringEl = ringRef.current;
    const currentAngle = readRingAngleDeg(spinAnimRef.current);
    if (spinAnimRef.current) {
      try {
        spinAnimRef.current.cancel();
      } catch {
        // Ignora.
      }
      spinAnimRef.current = null;
    }
    if (ringEl && typeof ringEl.animate === 'function') {
      const ringColorAnim = ringEl.animate(
        [{ fill: '#EFE7DC' }, { fill: '#232323' }],
        {
          duration: 200,
          easing: EASE_OUT,
          fill: 'forwards',
        }
      );
      activeWaapiRef.current.push(ringColorAnim);

      let targetAngle = 360;
      if (360 - currentAngle < 60) {
        targetAngle = 720;
      }
      const settleAnim = ringEl.animate(
        [
          { transform: `rotate(${currentAngle.toFixed(2)}deg)` },
          { transform: `rotate(${targetAngle}deg)` },
        ],
        {
          duration: INTRO_IMPACT_TO_READY_MS,
          easing: EASE_OUT,
          fill: 'forwards',
        }
      );
      activeWaapiRef.current.push(settleAnim);
    }

    // T+700 -> Pronto (pausa T+700 a T+1300).
    registerTimer(() => {
      if (finishedRef.current) return;
      onPhaseChange('pronto');
      setLiveAnnouncement('Painel pronto');
    }, INTRO_IMPACT_TO_READY_MS);

    // T+1300 -> Revelando (T+1300 a T+1900).
    registerTimer(() => {
      if (finishedRef.current) return;
      onPhaseChange('revelando');
      // Dispara tab-enter e count-in do painel AGORA, junto do fechamento circular.
      setDocumentIntroState('revelando');

      const gateEl = gateRef.current;
      const revealOrigin = getLogoCenterOrigin();
      if (gateEl && typeof gateEl.animate === 'function') {
        const revealAnim = gateEl.animate(
          [
            { clipPath: `circle(${revealOrigin.maxRadius}px at ${revealOrigin.cx}px ${revealOrigin.cy}px)` },
            { clipPath: `circle(0px at ${revealOrigin.cx}px ${revealOrigin.cy}px)` },
          ],
          {
            duration: INTRO_REVEAL_DURATION_MS,
            easing: EASE_IN_OUT,
            fill: 'forwards',
          }
        );
        activeWaapiRef.current.push(revealAnim);
        revealAnim.onfinish = () => {
          finishSequence();
        };
      } else {
        registerTimer(finishSequence, INTRO_REVEAL_DURATION_MS);
      }
    }, INTRO_IMPACT_TO_READY_MS + INTRO_READY_PAUSE_MS);
  }, [finishSequence, getLogoCenterOrigin, onPhaseChange, registerTimer]);

  const handleEnterClick = () => {
    if (phaseRef.current !== 'porta' || enterFading || finishedRef.current) return;

    const prefersReduced =
      typeof window !== 'undefined' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    const rawAudioPromise = rawAudioPromiseRef.current ?? fetchIntroAudioBuffer();
    rawAudioPromiseRef.current = rawAudioPromise;

    // Gesto do usuário desbloqueia o AudioContext sincronamente antes de qualquer await.
    const audioReadyPromise = soundEnabledRef.current
      ? unlockAndDecodeIntroAudio(rawAudioPromise, prefersReduced ? 900 : 3500).then((buf) => {
          decodedAudioRef.current = buf;
        })
      : Promise.resolve();

    if (prefersReduced) {
      setEnterFading(true);
      setLiveAnnouncement('Carregando painel…');
      onPhaseChange('carregando');

      void audioReadyPromise.then(() => {
        if (finishedRef.current) return;
        if (soundEnabledRef.current && decodedAudioRef.current) {
          playIntroSizzle(decodedAudioRef.current);
        }
        setLiveAnnouncement('Painel pronto');
        onPhaseChange('revelando');
        setDocumentIntroState('revelando');

        const gateEl = gateRef.current;
        if (gateEl && typeof gateEl.animate === 'function') {
          const fadeAnim = gateEl.animate([{ opacity: 1 }, { opacity: 0 }], {
            duration: INTRO_REDUCED_FADE_MS,
            easing: 'ease-out',
            fill: 'forwards',
          });
          activeWaapiRef.current.push(fadeAnim);
          fadeAnim.onfinish = () => {
            finishSequence();
          };
        } else {
          registerTimer(finishSequence, INTRO_REDUCED_FADE_MS);
        }
      });
      return;
    }

    // Modo completo: botão Entrar some em 150 ms; após 150 ms entra o botão Pular.
    setEnterFading(true);
    setLiveAnnouncement('Carregando painel…');
    onPhaseChange('carregando');

    registerTimer(() => {
      if (finishedRef.current) return;
      if (phaseRef.current === 'carregando' || phaseRef.current === 'aguardando') {
        setSkipVisible(true);
        window.requestAnimationFrame(() => {
          skipButtonRef.current?.focus({ preventScroll: true });
        });
      }
    }, 150);

    let allReady = false;
    void Promise.all([
      waitForFontsReady(),
      preloadAndDecodePoster(),
      audioReadyPromise,
    ]).then(() => {
      allReady = true;
    });

    const clickStart = performance.now();
    let switchedToWaiting = false;
    let visualProgress = 0;
    let lastFrameTime = clickStart;

    const monoPath = monogramPathRef.current;
    const len = monogramLenRef.current;
    if (monoPath) {
      monoPath.style.strokeDasharray = `${len + 1}`;
      monoPath.style.strokeDashoffset = `${len + 1}`;
      monoPath.style.opacity = '0.25';
    }

    const spinAnim = spinAnimRef.current;
    const initialRate = spinAnim?.playbackRate ?? 1;
    const targetRate = 3.75; // 30s / 8s = 3.75x

    const stepFrame = (now: number) => {
      if (finishedRef.current) return;
      const elapsed = now - clickStart;
      const dt = Math.max(0, Math.min(64, now - lastFrameTime));
      lastFrameTime = now;

      // Aceleração suave do anel para 1 volta a cada 8s, sem salto de ângulo.
      if (spinAnim) {
        const rateT = Math.min(1, elapsed / 480);
        const easedRateT = 1 - Math.pow(1 - rateT, 3);
        const nextRate = initialRate + (targetRate - initialRate) * easedRateT;
        if (Math.abs(spinAnim.playbackRate - nextRate) > 0.005) {
          spinAnim.playbackRate = nextRate;
        }
      }

      const forceFinish = elapsed >= INTRO_MAX_LOADING_MS;
      const canFinish = allReady || forceFinish;

      // O traço avança pelo tempo mínimo, mas NUNCA chega a 100% antes de tudo estar pronto.
      const minFraction = Math.min(1, elapsed / INTRO_MIN_LOADING_MS);
      const targetProgress = canFinish
        ? easeOutProgress(minFraction)
        : Math.min(0.92, easeOutProgress(minFraction) * 0.92);

      if (targetProgress > visualProgress) {
        const catchup = (targetProgress - visualProgress) * Math.min(1, dt / 90);
        visualProgress = Math.min(targetProgress, visualProgress + Math.max(catchup, dt / 3600));
      }

      if (monoPath) {
        const dashOffset = Math.max(0, (len + 1) * (1 - visualProgress));
        monoPath.style.strokeDashoffset = `${dashOffset.toFixed(1)}`;
        if (!switchedToWaiting) {
          const op = 0.25 + 0.75 * Math.min(1, elapsed / 320);
          monoPath.style.opacity = `${op.toFixed(3)}`;
        }
      }

      if (elapsed >= INTRO_MIN_LOADING_MS && !canFinish && !switchedToWaiting) {
        switchedToWaiting = true;
        onPhaseChange('aguardando');
        if (monoPath && typeof monoPath.animate === 'function') {
          pulseAnimRef.current = monoPath.animate(
            [{ opacity: 1 }, { opacity: 0.6 }, { opacity: 1 }],
            {
              duration: 1200,
              iterations: Infinity,
              easing: 'ease-in-out',
            }
          );
        }
      }

      if (elapsed >= INTRO_MIN_LOADING_MS && canFinish && visualProgress >= 0.992) {
        if (monoPath) {
          monoPath.style.strokeDashoffset = '0';
          monoPath.style.opacity = '1';
        }
        startImpactSequence();
        return;
      }

      rafIdRef.current = window.requestAnimationFrame(stepFrame);
    };

    rafIdRef.current = window.requestAnimationFrame(stepFrame);
  };

  const isLoading = phase === 'carregando' || phase === 'aguardando';
  const showEnterControls = phase === 'porta' || (isLoading && !skipVisible);

  return (
    <div
      ref={gateRef}
      data-intro-gate=""
      data-phase={phase}
      role="region"
      aria-label="Entrada do painel"
      aria-busy={isLoading}
      className="intro-gate fixed inset-0 z-[100] overflow-hidden select-none"
    >
      {/* Fundo basalto com textura sutil */}
      <div className="intro-gate__basalt absolute inset-0" aria-hidden="true" />

      {/* Círculo expansivo no vermelho oficial #D84B37 */}
      <div ref={redLayerRef} className="intro-gate__brand-red absolute inset-0" aria-hidden="true" />

      {/* Região viva estável (vazia na montagem) para leitores de tela */}
      <div role="status" aria-live="polite" aria-atomic="true" className="sr-only">
        {liveAnnouncement}
      </div>

      {/* Controle de som no canto superior direito */}
      <div className="absolute top-4 right-4 sm:top-6 sm:right-6 z-20">
        <button
          type="button"
          onClick={handleToggleSound}
          aria-pressed={soundEnabled}
          title={soundEnabled ? 'Desativar som da entrada' : 'Ativar som da entrada'}
          className="intro-gate__sound-btn inline-flex min-h-[44px] min-w-[44px] items-center gap-2 rounded-xl px-3.5 py-2 text-xs font-semibold transition-colors duration-150"
        >
          {soundEnabled ? (
            <Volume2 className="h-4 w-4 shrink-0" aria-hidden="true" />
          ) : (
            <VolumeX className="h-4 w-4 shrink-0" aria-hidden="true" />
          )}
          <span>{soundEnabled ? 'Som ligado' : 'Som desligado'}</span>
        </button>
      </div>

      {/* Grade de 3 linhas mantém a logo exatamente centralizada sem salto quando botões mudam */}
      <div className="relative z-10 grid h-dvh w-full grid-rows-[1fr_auto_1fr] items-center justify-items-center px-6">
        <div aria-hidden="true" />

        {/* Palco central da logo + fios de vapor */}
        <div ref={logoWrapRef} className="intro-gate__logo-box relative flex items-center justify-center">
          {/* 4 fios de vapor creme sobre o topo do MT */}
          <div
            className="pointer-events-none absolute inset-x-0 top-[4%] h-[34%] overflow-visible"
            aria-hidden="true"
          >
            {STEAM_WISPS.map((wisp, idx) => (
              <div
                key={wisp.id}
                ref={(el) => {
                  steamRefs.current[idx] = el;
                }}
                className={`intro-gate__steam-wisp absolute bottom-0 ${wisp.leftClass} h-20 w-6 -translate-x-1/2 opacity-0`}
              >
                <svg viewBox="0 0 24 80" className="h-full w-full overflow-visible" aria-hidden="true">
                  <path
                    d={wisp.d}
                    fill="none"
                    stroke="var(--color-intro-cream)"
                    strokeWidth="2.8"
                    strokeLinecap="round"
                  />
                </svg>
              </div>
            ))}
          </div>

          <MinasTcheLogo
            className="intro-gate__svg h-full w-full"
            ringRef={ringRef}
            monogramPathRef={monogramPathRef}
            ringColor="var(--color-intro-cream)"
            monogramFill="rgba(35, 35, 35, 0)"
            monogramStroke="var(--color-brand-red)"
            monogramStrokeWidth={2.6}
            monogramOpacity={phase === 'porta' ? 0.25 : 1}
          />
        </div>

        {/* Controles abaixo da logo */}
        <div className="flex w-full max-w-sm flex-col items-center self-start pt-6 sm:pt-8">
          {showEnterControls && (
            <div
              className={`flex flex-col items-center gap-3 transition-[opacity,transform] duration-150 ease-[var(--ease-out)] ${
                enterFading ? 'pointer-events-none scale-[0.97] opacity-0' : 'opacity-100'
              }`}
            >
              <button
                ref={enterButtonRef}
                type="button"
                disabled={enterFading}
                onClick={handleEnterClick}
                className="intro-gate__cta inline-flex min-h-[44px] min-w-[148px] items-center justify-center rounded-xl px-8 py-2.5 font-display text-base font-bold tracking-tight transition-colors duration-150"
              >
                Entrar
              </button>
              <p className="intro-gate__caption rounded-full px-3.5 py-1 text-[13px] font-medium">
                Central IA · Painel da operação
              </p>
            </div>
          )}

          {isLoading && skipVisible && (
            <div className="intro-fade-in flex flex-col items-center gap-2.5">
              <button
                ref={skipButtonRef}
                type="button"
                onClick={handleSkip}
                aria-keyshortcuts="Escape"
                className="intro-gate__skip-btn inline-flex min-h-[44px] items-center gap-2 rounded-xl px-5 py-2 text-xs font-semibold transition-colors duration-150"
              >
                <span>Pular</span>
                <kbd className="rounded border border-white/15 bg-black/25 px-1.5 py-0.5 font-code text-[10px]">
                  Esc
                </kbd>
              </button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

/**
 * Envolve a árvore do servidor no layout raiz mantendo o conteúdo `inert`
 * enquanto a camada de entrada está ativa, e renderiza `IntroGate` fora da área inerte.
 */
export function IntroShell({ children }: { children: React.ReactNode }) {
  const initialSkip = useSyncExternalStore(
    subscribeNoop,
    readInitialShouldSkipIntro,
    getServerInitialSkip
  );

  const [phase, setPhase] = useState<IntroPhase>('porta');
  const shouldFocusContentRef = useRef(false);

  const effectivePhase: IntroPhase = initialSkip ? 'fim' : phase;
  const isGateMounted = effectivePhase !== 'fim';

  // Sincroniza data-intro em <html> mesmo após remount do Strict Mode em desenvolvimento.
  useLayoutEffect(() => {
    if (initialSkip) {
      setDocumentIntroState('pular');
      return;
    }
    if (effectivePhase === 'revelando') {
      setDocumentIntroState('revelando');
    } else if (effectivePhase === 'fim') {
      setDocumentIntroState('fim');
    } else {
      setDocumentIntroState('ativo');
    }
  }, [initialSkip, effectivePhase]);

  useEffect(() => {
    if (effectivePhase !== 'fim' || !shouldFocusContentRef.current) return;
    shouldFocusContentRef.current = false;
    const focusMain = () => {
      const main = document.getElementById('conteudo');
      main?.focus({ preventScroll: true });
    };
    focusMain();
    if (document.activeElement?.id !== 'conteudo') {
      const raf = window.requestAnimationFrame(focusMain);
      return () => window.cancelAnimationFrame(raf);
    }
  }, [effectivePhase]);

  const handlePhaseChange = useCallback((next: IntroPhase) => {
    setPhase(next);
  }, []);

  const handleComplete = useCallback(() => {
    shouldFocusContentRef.current = true;
    setPhase('fim');
  }, []);

  return (
    <>
      <div data-intro-app-shell="" inert={isGateMounted ? true : undefined}>
        {children}
      </div>
      {isGateMounted && (
        <IntroGate
          phase={effectivePhase}
          onPhaseChange={handlePhaseChange}
          onComplete={handleComplete}
        />
      )}
    </>
  );
}
