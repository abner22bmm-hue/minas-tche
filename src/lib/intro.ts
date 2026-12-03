export const INTRO_SEEN_STORAGE_KEY = 'mt:intro-vista';
export const INTRO_SOUND_STORAGE_KEY = 'mt:intro-som';
export const INTRO_AUDIO_URL = '/assets/intro-sizzle.mp3';
export const INTRO_POSTER_URL = '/assets/hero-oven-poster.webp';

export const INTRO_MIN_LOADING_MS = 1800;
export const INTRO_MAX_LOADING_MS = 6000;
export const INTRO_ITEM_TIMEOUT_MS = 3500;
export const INTRO_IMPACT_TO_READY_MS = 700;
export const INTRO_READY_PAUSE_MS = 600;
export const INTRO_REVEAL_DURATION_MS = 600;
export const INTRO_REDUCED_FADE_MS = 300;

export type IntroPhase =
  | 'porta'
  | 'carregando'
  | 'aguardando'
  | 'impacto'
  | 'pronto'
  | 'revelando'
  | 'fim';

/**
 * Script síncrono executado no `<head>` antes da hidratação para evitar flash (FOUC):
 * - `?intro=0` -> marca `data-intro="pular"`
 * - `?intro=1` -> marca `data-intro="ativo"` (força mesmo se já visto)
 * - `sessionStorage['mt:intro-vista']` -> marca `data-intro="pular"`
 * - caso contrário -> marca `data-intro="ativo"`
 */
export const INTRO_PREHYDRATION_SCRIPT = `(function(){try{var q=new URLSearchParams(window.location.search).get('intro');var skip=false;if(q==='0'){skip=true;}else if(q==='1'){skip=false;}else if(window.sessionStorage.getItem('${INTRO_SEEN_STORAGE_KEY}')){skip=true;}document.documentElement.setAttribute('data-intro',skip?'pular':'ativo');}catch(e){document.documentElement.setAttribute('data-intro','ativo');}})();`;

let cachedInitialSkip: boolean | null = null;

/**
 * Lê a decisão inicial (por carregamento de documento) sobre pular a intro.
 * Cacheada em módulo para que navegações de aba via `router.replace` não reabram a camada.
 */
export function readInitialShouldSkipIntro(): boolean {
  if (typeof window === 'undefined') return false;
  if (cachedInitialSkip !== null) return cachedInitialSkip;
  try {
    const query = new URLSearchParams(window.location.search).get('intro');
    if (query === '0') {
      cachedInitialSkip = true;
      return true;
    }
    if (query === '1') {
      cachedInitialSkip = false;
      return false;
    }
    cachedInitialSkip = Boolean(window.sessionStorage.getItem(INTRO_SEEN_STORAGE_KEY));
    return cachedInitialSkip;
  } catch {
    cachedInitialSkip = false;
    return false;
  }
}

export function markIntroSeen(): void {
  if (typeof window === 'undefined') return;
  try {
    window.sessionStorage.setItem(INTRO_SEEN_STORAGE_KEY, '1');
  } catch {
    // Modo privado ou storage bloqueado — falha silenciosa segura.
  }
}

export function readIntroSoundPreference(): boolean {
  if (typeof window === 'undefined') return true;
  try {
    const raw = window.localStorage.getItem(INTRO_SOUND_STORAGE_KEY);
    if (raw === '0' || raw === 'false') return false;
    return true;
  } catch {
    return true;
  }
}

export function writeIntroSoundPreference(enabled: boolean): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(INTRO_SOUND_STORAGE_KEY, enabled ? '1' : '0');
  } catch {
    // Modo privado ou quota indisponível — falha silenciosa segura.
  }
}

export function setDocumentIntroState(state: 'ativo' | 'revelando' | 'pular' | 'fim'): void {
  if (typeof document === 'undefined') return;
  document.documentElement.setAttribute('data-intro', state);
}

export function raceWithTimeout<T>(promise: Promise<T>, timeoutMs: number, fallback: T): Promise<T> {
  return new Promise((resolve) => {
    let settled = false;
    const timer = window.setTimeout(() => {
      if (!settled) {
        settled = true;
        resolve(fallback);
      }
    }, timeoutMs);

    promise.then(
      (value) => {
        if (!settled) {
          settled = true;
          window.clearTimeout(timer);
          resolve(value);
        }
      },
      () => {
        if (!settled) {
          settled = true;
          window.clearTimeout(timer);
          resolve(fallback);
        }
      }
    );
  });
}

export function waitForFontsReady(timeoutMs = INTRO_ITEM_TIMEOUT_MS): Promise<void> {
  if (typeof document === 'undefined' || !document.fonts?.ready) {
    return Promise.resolve();
  }
  return raceWithTimeout(
    document.fonts.ready.then(() => undefined),
    timeoutMs,
    undefined
  );
}

export function preloadAndDecodePoster(
  url = INTRO_POSTER_URL,
  timeoutMs = INTRO_ITEM_TIMEOUT_MS
): Promise<void> {
  if (typeof window === 'undefined') return Promise.resolve();
  const img = new window.Image();
  img.src = url;

  const loadPromise = new Promise<void>((resolve) => {
    if (typeof img.decode === 'function') {
      img.decode().then(
        () => resolve(),
        () => resolve()
      );
      return;
    }
    if (img.complete) {
      resolve();
      return;
    }
    img.onload = () => resolve();
    img.onerror = () => resolve();
  });

  return raceWithTimeout(loadPromise, timeoutMs, undefined);
}

// =============================================================================
// Web Audio API (singleton AudioContext + limpeza de nós após reprodução)
// =============================================================================

let sharedAudioContext: AudioContext | null = null;
let activeSourceNode: AudioBufferSourceNode | null = null;
let activeGainNode: GainNode | null = null;

function getAudioContext(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  try {
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return null;
    if (!sharedAudioContext || sharedAudioContext.state === 'closed') {
      sharedAudioContext = new AudioCtx();
    }
    return sharedAudioContext;
  } catch {
    return null;
  }
}

/**
 * Busca o MP3 do chiado assim que a porta monta, sem inicializar AudioContext antes do gesto.
 */
export async function fetchIntroAudioBuffer(
  signal?: AbortSignal,
  timeoutMs = INTRO_ITEM_TIMEOUT_MS
): Promise<ArrayBuffer | null> {
  if (typeof window === 'undefined' || typeof window.fetch !== 'function') return null;

  const controller = new AbortController();
  const onExternalAbort = () => controller.abort();
  signal?.addEventListener('abort', onExternalAbort, { once: true });

  const timeoutId = window.setTimeout(() => controller.abort(), timeoutMs);

  try {
    const response = await window.fetch(INTRO_AUDIO_URL, {
      signal: controller.signal,
      cache: 'force-cache',
    });
    if (!response.ok) return null;
    return await response.arrayBuffer();
  } catch {
    return null;
  } finally {
    window.clearTimeout(timeoutId);
    signal?.removeEventListener('abort', onExternalAbort);
  }
}

/**
 * Deve ser chamada sincronamente dentro do clique em "Entrar":
 * cria/retoma o AudioContext no gesto do usuário e decodifica o MP3.
 */
export function unlockAndDecodeIntroAudio(
  rawBufferPromise: Promise<ArrayBuffer | null>,
  timeoutMs = INTRO_ITEM_TIMEOUT_MS
): Promise<AudioBuffer | null> {
  const ctx = getAudioContext();
  if (!ctx) return Promise.resolve(null);

  if (ctx.state === 'suspended') {
    void ctx.resume().catch(() => {});
  }

  const decodeTask = (async () => {
    const raw = await raceWithTimeout(rawBufferPromise, timeoutMs, null);
    if (!raw || raw.byteLength === 0) return null;
    try {
      return await ctx.decodeAudioData(raw.slice(0));
    } catch {
      return null;
    }
  })();

  return raceWithTimeout(decodeTask, timeoutMs, null);
}

/**
 * Dispara o chiado decodificado no frame exato do impacto:
 * BufferSource -> GainNode (0.8) -> destination, start(0).
 */
export function playIntroSizzle(decodedBuffer: AudioBuffer | null): void {
  if (!decodedBuffer) return;
  const ctx = getAudioContext();
  if (!ctx) return;

  try {
    if (ctx.state === 'suspended') {
      void ctx.resume().catch(() => {});
    }

    stopIntroSizzle();

    const source = ctx.createBufferSource();
    source.buffer = decodedBuffer;

    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.8, ctx.currentTime);

    source.connect(gain);
    gain.connect(ctx.destination);

    activeSourceNode = source;
    activeGainNode = gain;

    source.onended = () => {
      try {
        source.disconnect();
        gain.disconnect();
      } catch {
        // Ignora desconexão redundante.
      }
      if (activeSourceNode === source) activeSourceNode = null;
      if (activeGainNode === gain) activeGainNode = null;
    };

    source.start(0);
  } catch {
    // Falha silenciosa segura: nunca quebra a sequência visual nem emite erro no console.
  }
}

export function stopIntroSizzle(): void {
  if (activeSourceNode) {
    try {
      activeSourceNode.stop();
    } catch {
      // Nó pode já ter terminado.
    }
    try {
      activeSourceNode.disconnect();
    } catch {
      // Ignora.
    }
    activeSourceNode = null;
  }
  if (activeGainNode) {
    try {
      activeGainNode.disconnect();
    } catch {
      // Ignora.
    }
    activeGainNode = null;
  }
}
