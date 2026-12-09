import { STATIC_AUDIO_IDS } from 'virtual:static-audio-ids';
import { db, getDefaultTTSProvider } from '@/db';
import { useToastStore } from '@/store/useToastStore';
import type { TTSProviderType, UserSettings } from '@/types';

export interface TTSOptions {
  voiceURI?: string;
  lang?: string;
  rate?: number;
  cardId?: string;
  audioUrl?: string;
  preferStaticAudio?: boolean;
  provider?: TTSProviderType;
  proxyUrl?: string;
  elevenLabsApiKey?: string;
  elevenLabsVoiceId?: string;
  elevenLabsModel?: string;
  signal?: AbortSignal;
  onStatusChange?: (status: 'idle' | 'loading' | 'playing' | 'error') => void;
}

export interface TTSPlaybackResult {
  usedProvider:
    | 'card_audio'
    | 'static_audio'
    | 'idb_cache'
    | 'proxy'
    | 'elevenlabs_byok'
    | 'webspeech'
    | 'none';
  fallbackUsed: boolean;
  error?: string;
}

// Tiny valid silent WAV used to unlock the single shared Audio element on the user's first tap (iOS/iPadOS)
const SILENT_AUDIO_DATA_URI =
  'data:audio/wav;base64,UklGRigAAABXQVZFZm10IBIAAAABAAEARKwAAIhYAQACABAAAABkYXRhAgAAAAEA';

const staticAudioIdSet = new Set<string>(STATIC_AUDIO_IDS);

let activeController: AbortController | null = null;
let debounceTimer: ReturnType<typeof setTimeout> | null = null;
let sharedAudio: HTMLAudioElement | null = null;
let activeObjectUrl: string | null = null;
let playbackSeq = 0;
let audioUnlocked = false;
let unlockListenersAttached = false;
let unlockInFlight = false;
let gestureSawRealPlay = false;

export function hasStaticCardAudio(cardId?: string): boolean {
  const id = cardId?.trim();
  return Boolean(id && staticAudioIdSet.has(id));
}

export function getCardStaticAudioUrl(cardId: string): string {
  const rawBase = import.meta.env.BASE_URL || '/';
  const base = rawBase.endsWith('/') ? rawBase : `${rawBase}/`;
  return `${base}audio/${encodeURIComponent(cardId.trim())}.mp3`;
}

export function registerStaticAudioIds(ids: Iterable<string>): void {
  for (const id of ids) {
    const clean = id.trim();
    if (clean) staticAudioIdSet.add(clean);
  }
}

export function getProxyUrl(): string {
  return (import.meta.env.VITE_TTS_PROXY_URL || '').trim().replace(/\/+$/, '');
}

export function resolveTTSProvider(settings?: Partial<UserSettings>): TTSProviderType {
  if (settings?.ttsProvider) {
    if (settings.ttsProvider === 'proxy' && !getProxyUrl()) {
      return 'webspeech';
    }
    return settings.ttsProvider;
  }
  return getDefaultTTSProvider();
}

export function isTTSSupported(): boolean {
  return (
    typeof window !== 'undefined' && ('speechSynthesis' in window || typeof Audio !== 'undefined')
  );
}

export function isWebSpeechSupported(): boolean {
  return typeof window !== 'undefined' && 'speechSynthesis' in window;
}

export function getAvailableVoices(): SpeechSynthesisVoice[] {
  if (!isWebSpeechSupported()) return [];
  return window.speechSynthesis.getVoices();
}

export function pickVoiceForLang(
  lang: string,
  preferredVoiceURI?: string
): SpeechSynthesisVoice | undefined {
  const voices = getAvailableVoices();
  if (voices.length === 0) return undefined;

  const targetPrefix = lang.split('-')[0].toLowerCase();
  if (preferredVoiceURI) {
    const preferred = voices.find((v) => v.voiceURI === preferredVoiceURI);
    if (preferred && preferred.lang.toLowerCase().startsWith(targetPrefix)) {
      return preferred;
    }
  }

  return (
    voices.find((v) => v.lang.toLowerCase() === lang.toLowerCase()) ||
    voices.find((v) => v.lang.toLowerCase().startsWith(targetPrefix))
  );
}

export function speakWithWebSpeech(text: string, options: TTSOptions = {}): boolean {
  if (!isWebSpeechSupported() || !text.trim()) return false;

  try {
    window.speechSynthesis.cancel();
    const utterance = new SpeechSynthesisUtterance(text);
    const targetLang = options.lang || 'en-US';
    utterance.lang = targetLang;
    utterance.rate = Math.min(2, Math.max(0.5, options.rate ?? 1));

    const matchedVoice = pickVoiceForLang(targetLang, options.voiceURI);
    if (matchedVoice) {
      utterance.voice = matchedVoice;
    }

    window.speechSynthesis.speak(utterance);
    return true;
  } catch {
    return false;
  }
}

// Keep backward-compatible synchronous helper
export function speakText(text: string, options: TTSOptions = {}): boolean {
  return speakWithWebSpeech(text, options);
}

function cleanupActiveAudio(): void {
  if (sharedAudio) {
    try {
      sharedAudio.pause();
    } catch {
      // Ignore cleanup errors
    }
  }
  if (activeObjectUrl) {
    URL.revokeObjectURL(activeObjectUrl);
    activeObjectUrl = null;
  }
}

export function stopSpeaking(): void {
  if (debounceTimer) {
    clearTimeout(debounceTimer);
    debounceTimer = null;
  }
  if (activeController) {
    activeController.abort();
    activeController = null;
  }
  cleanupActiveAudio();
  if (isWebSpeechSupported()) {
    window.speechSynthesis.cancel();
  }
}

export function getSharedAudio(): HTMLAudioElement | null {
  if (typeof Audio === 'undefined') return null;
  if (!sharedAudio) {
    sharedAudio = new Audio();
    sharedAudio.preload = 'auto';
    (sharedAudio as HTMLAudioElement & { playsInline?: boolean }).playsInline = true;
  }
  return sharedAudio;
}

function handleGestureCaptureStart(): void {
  gestureSawRealPlay = false;
}

function detachUnlockListeners(): void {
  if (!unlockListenersAttached || typeof document === 'undefined') return;
  document.removeEventListener('click', handleGestureCaptureStart, true);
  document.removeEventListener('keydown', handleGestureCaptureStart, true);
  document.removeEventListener('touchend', handleFirstInteraction, false);
  document.removeEventListener('click', handleFirstInteraction, false);
  document.removeEventListener('keydown', handleFirstInteraction, false);
  unlockListenersAttached = false;
}

export function isAudioUnlocked(): boolean {
  return audioUnlocked;
}

export function unlockSharedAudio(): Promise<boolean> {
  if (audioUnlocked) {
    detachUnlockListeners();
    return Promise.resolve(true);
  }
  const audio = getSharedAudio();
  if (!audio) return Promise.resolve(false);
  if (unlockInFlight) return Promise.resolve(false);

  unlockInFlight = true;
  const unlockSeq = ++playbackSeq;
  const prevMuted = Boolean(audio.muted);
  audio.muted = true;
  audio.playbackRate = 1;
  audio.src = SILENT_AUDIO_DATA_URI;

  try {
    const playResult = audio.play();
    return Promise.resolve(playResult)
      .then(() => {
        audioUnlocked = true;
        unlockInFlight = false;
        if (playbackSeq === unlockSeq) {
          try {
            audio.pause();
          } catch {
            // Ignore pause errors on unlocked element
          }
          audio.muted = prevMuted;
        }
        detachUnlockListeners();
        return true;
      })
      .catch(() => {
        unlockInFlight = false;
        if (playbackSeq === unlockSeq) {
          audio.muted = prevMuted;
        }
        return false;
      });
  } catch {
    unlockInFlight = false;
    if (playbackSeq === unlockSeq) {
      audio.muted = prevMuted;
    }
    return Promise.resolve(false);
  }
}

function handleFirstInteraction(event: Event): void {
  if (audioUnlocked) {
    detachUnlockListeners();
    return;
  }
  const target = event.target instanceof Element ? event.target : null;
  if (event.type === 'touchend' && target?.closest('[data-tts-trigger="true"]')) {
    return;
  }
  if ((event.type === 'click' || event.type === 'keydown') && gestureSawRealPlay) {
    return;
  }
  void unlockSharedAudio();
}

export function initAudioUnlock(): void {
  if (audioUnlocked || unlockListenersAttached || typeof document === 'undefined') return;
  unlockListenersAttached = true;
  document.addEventListener('click', handleGestureCaptureStart, { capture: true, passive: true });
  document.addEventListener('keydown', handleGestureCaptureStart, { capture: true, passive: true });
  document.addEventListener('touchend', handleFirstInteraction, { capture: false, passive: true });
  document.addEventListener('click', handleFirstInteraction, { capture: false, passive: true });
  document.addEventListener('keydown', handleFirstInteraction, { capture: false, passive: true });
}

export function resetTTSForTests(): void {
  stopSpeaking();
  detachUnlockListeners();
  sharedAudio = null;
  playbackSeq = 0;
  audioUnlocked = false;
  unlockInFlight = false;
  gestureSawRealPlay = false;
  staticAudioIdSet.clear();
  for (const id of STATIC_AUDIO_IDS) {
    staticAudioIdSet.add(id);
  }
}

async function playAudioSource(src: string, rate: number): Promise<void> {
  const audio = getSharedAudio();
  if (!audio) {
    throw new Error('HTMLAudioElement is unavailable in this environment');
  }
  const playToken = ++playbackSeq;
  gestureSawRealPlay = true;
  if (activeObjectUrl && src !== activeObjectUrl) {
    URL.revokeObjectURL(activeObjectUrl);
    activeObjectUrl = null;
  }
  try {
    audio.pause();
  } catch {
    // Ignore pause errors before playing new src
  }
  const clampedRate = Math.min(2, Math.max(0.5, rate || 0.8));
  const pitchAudio = audio as HTMLAudioElement & {
    preservesPitch?: boolean;
    webkitPreservesPitch?: boolean;
  };
  pitchAudio.preservesPitch = true;
  pitchAudio.webkitPreservesPitch = true;
  audio.muted = false;
  audio.defaultPlaybackRate = clampedRate;
  audio.src = src;
  audio.playbackRate = clampedRate;
  try {
    audio.currentTime = 0;
  } catch {
    // Ignore InvalidStateError before metadata is loaded
  }
  await audio.play();
  audio.playbackRate = clampedRate;
  if (playbackSeq === playToken) {
    audioUnlocked = true;
    unlockInFlight = false;
    detachUnlockListeners();
  }
}

async function playAudioBytes(buffer: ArrayBuffer, mimeType: string, rate: number): Promise<void> {
  cleanupActiveAudio();
  const blob = new Blob([buffer], { type: mimeType || 'audio/mpeg' });
  activeObjectUrl = URL.createObjectURL(blob);
  await playAudioSource(activeObjectUrl, rate);
}

export function buildTTSCacheKey(
  text: string,
  lang: string,
  voiceId: string,
  model: string
): string {
  return `${lang}::${voiceId}::${model}::${text.trim()}`;
}

export class ProxyTTSProvider {
  readonly baseUrl: string;

  constructor(baseUrl: string = getProxyUrl()) {
    this.baseUrl = baseUrl.replace(/\/+$/, '');
  }

  async fetchAudio(
    params: { text: string; lang: string; voiceId?: string; model?: string },
    signal?: AbortSignal
  ): Promise<{ data: ArrayBuffer; mimeType: string }> {
    if (!this.baseUrl) {
      throw new Error('TTS proxy URL is not configured');
    }
    const response = await fetch(`${this.baseUrl}/tts`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        text: params.text.trim().slice(0, 200),
        lang: params.lang,
        voiceId: params.voiceId || undefined,
        model: params.model || undefined,
      }),
      signal,
    });

    if (!response.ok) {
      let message = `Proxy TTS failed (${response.status})`;
      try {
        const errBody = (await response.json()) as { error?: string };
        if (errBody?.error) message = errBody.error;
      } catch {
        // Ignore parse error
      }
      throw new Error(message);
    }

    const data = await response.arrayBuffer();
    return {
      data,
      mimeType: response.headers.get('Content-Type') || 'audio/mpeg',
    };
  }
}

export class ElevenLabsBYOKProvider {
  async fetchAudio(
    params: {
      text: string;
      apiKey: string;
      voiceId?: string;
      model?: string;
    },
    signal?: AbortSignal
  ): Promise<{ data: ArrayBuffer; mimeType: string }> {
    if (!params.apiKey.trim()) {
      throw new Error('ElevenLabs API key is missing');
    }
    const voiceId = params.voiceId?.trim() || 'EXAVITQu4vr4xnSDxMaL';
    const model = params.model?.trim() || 'eleven_multilingual_v2';

    const response = await fetch(
      `https://api.elevenlabs.io/v1/text-to-speech/${encodeURIComponent(voiceId)}`,
      {
        method: 'POST',
        headers: {
          'xi-api-key': params.apiKey.trim(),
          'Content-Type': 'application/json',
          Accept: 'audio/mpeg',
        },
        body: JSON.stringify({
          text: params.text.trim().slice(0, 200),
          model_id: model,
        }),
        signal,
      }
    );

    if (!response.ok) {
      throw new Error(`ElevenLabs request failed (${response.status})`);
    }

    const data = await response.arrayBuffer();
    return {
      data,
      mimeType: response.headers.get('Content-Type') || 'audio/mpeg',
    };
  }
}

export async function checkProxyHealth(
  proxyUrl: string = getProxyUrl()
): Promise<'reachable' | 'error' | 'unconfigured'> {
  const base = proxyUrl.trim().replace(/\/+$/, '');
  if (!base) return 'unconfigured';
  try {
    const res = await fetch(`${base}/health`, { method: 'GET' });
    return res.ok ? 'reachable' : 'error';
  } catch {
    return 'error';
  }
}

/**
 * Full playback chain:
 * 1. card.audioUrl (if present)
 * 2. IndexedDB ttsCache
 * 3. Active provider (ProxyTTSProvider or ElevenLabsBYOKProvider) -> writes to IndexedDB cache
 * 4. WebSpeech fallback on any error (toast notification, no crash, no retry loop)
 */
export async function playTTS(text: string, options: TTSOptions = {}): Promise<TTSPlaybackResult> {
  const trimmed = text.trim();
  if (!trimmed) {
    return { usedProvider: 'none', fallbackUsed: false };
  }

  if (debounceTimer) {
    clearTimeout(debounceTimer);
    debounceTimer = null;
  }

  if (activeController) {
    activeController.abort();
  }
  const controller = new AbortController();
  activeController = controller;

  const signal = options.signal ?? controller.signal;
  const rate = options.rate ?? 0.8;
  const lang = options.lang || 'en-US';
  const voiceId = options.elevenLabsVoiceId || 'EXAVITQu4vr4xnSDxMaL';
  const model = options.elevenLabsModel || 'eleven_multilingual_v2';
  const proxyUrl = options.proxyUrl ?? getProxyUrl();
  const provider: TTSProviderType = options.provider ?? (proxyUrl ? 'proxy' : 'webspeech');

  options.onStatusChange?.('loading');

  // Ensure first-interaction unlock listener is active even if playTTS is invoked outside App mount
  initAudioUnlock();

  // 1. Card-attached custom audioUrl
  if (options.audioUrl?.trim()) {
    try {
      await playAudioSource(options.audioUrl.trim(), rate);
      options.onStatusChange?.('playing');
      return { usedProvider: 'card_audio', fallbackUsed: false };
    } catch (err) {
      if (signal.aborted || (err instanceof DOMException && err.name === 'AbortError')) {
        options.onStatusChange?.('idle');
        return { usedProvider: 'none', fallbackUsed: false };
      }
      if (err instanceof DOMException && err.name === 'NotAllowedError') {
        options.onStatusChange?.('idle');
        return { usedProvider: 'none', fallbackUsed: false };
      }
      // Continue down fallback chain
    }
  }

  // 2. Pre-generated static MP3 at /audio/{id}.mp3 via the shared unlocked Audio instance
  const cardId = options.cardId?.trim();
  if (cardId && (options.preferStaticAudio || hasStaticCardAudio(cardId))) {
    try {
      await playAudioSource(getCardStaticAudioUrl(cardId), rate);
      options.onStatusChange?.('playing');
      return { usedProvider: 'static_audio', fallbackUsed: false };
    } catch (err) {
      if (signal.aborted || (err instanceof DOMException && err.name === 'AbortError')) {
        options.onStatusChange?.('idle');
        return { usedProvider: 'none', fallbackUsed: false };
      }
      if (err instanceof DOMException && err.name === 'NotAllowedError') {
        options.onStatusChange?.('idle');
        return { usedProvider: 'none', fallbackUsed: false };
      }
      // Missing or unplayable static MP3 -> fall back to dynamic TTS chain
    }
  }

  // If WebSpeech is explicitly chosen or no remote provider is configured
  if (provider === 'webspeech') {
    const ok = speakWithWebSpeech(trimmed, { ...options, lang, rate });
    options.onStatusChange?.(ok ? 'playing' : 'error');
    return {
      usedProvider: ok ? 'webspeech' : 'none',
      fallbackUsed: false,
      error: ok ? undefined : 'Web Speech API unavailable',
    };
  }

  const cacheKey = buildTTSCacheKey(trimmed, lang, voiceId, model);

  // 2. IndexedDB cache lookup
  try {
    const cached = await db.ttsCache.get(cacheKey);
    if (cached && cached.data) {
      if (signal.aborted) return { usedProvider: 'none', fallbackUsed: false };
      await playAudioBytes(cached.data, cached.mimeType, rate);
      options.onStatusChange?.('playing');
      return { usedProvider: 'idb_cache', fallbackUsed: false };
    }
  } catch {
    // Proceed to network provider if cache read fails
  }

  // 3. Remote provider (Proxy or ElevenLabs BYOK)
  try {
    let fetched: { data: ArrayBuffer; mimeType: string };
    if (provider === 'proxy') {
      const proxy = new ProxyTTSProvider(proxyUrl);
      fetched = await proxy.fetchAudio(
        { text: trimmed, lang, voiceId: options.elevenLabsVoiceId, model },
        signal
      );
    } else {
      const byok = new ElevenLabsBYOKProvider();
      fetched = await byok.fetchAudio(
        {
          text: trimmed,
          apiKey: options.elevenLabsApiKey || '',
          voiceId,
          model,
        },
        signal
      );
    }

    if (signal.aborted) {
      options.onStatusChange?.('idle');
      return { usedProvider: 'none', fallbackUsed: false };
    }

    // Store in IndexedDB cache
    try {
      await db.ttsCache.put({
        key: cacheKey,
        mimeType: fetched.mimeType,
        data: fetched.data.slice(0),
        createdAt: Date.now(),
      });
    } catch {
      // Ignore cache quota errors
    }

    await playAudioBytes(fetched.data, fetched.mimeType, rate);
    options.onStatusChange?.('playing');
    return { usedProvider: provider, fallbackUsed: false };
  } catch (err) {
    if (signal.aborted || (err instanceof DOMException && err.name === 'AbortError')) {
      options.onStatusChange?.('idle');
      return { usedProvider: 'none', fallbackUsed: false };
    }

    if (err instanceof DOMException && err.name === 'NotAllowedError') {
      options.onStatusChange?.('idle');
      return { usedProvider: 'none', fallbackUsed: false };
    }

    const reason = err instanceof Error ? err.message : 'TTS proxy unavailable';
    useToastStore.getState().pushToast({
      title: 'Audio fallback',
      description: `${reason} — falling back to browser voice.`,
      variant: 'warning',
    });

    // 4. WebSpeech fallback (no retry loop)
    const fallbackOk = speakWithWebSpeech(trimmed, { ...options, lang, rate });
    options.onStatusChange?.(fallbackOk ? 'error' : 'error');
    return {
      usedProvider: fallbackOk ? 'webspeech' : 'none',
      fallbackUsed: true,
      error: reason,
    };
  }
}

export function debouncedPlayTTS(text: string, options: TTSOptions = {}, delayMs = 180): void {
  if (debounceTimer) {
    clearTimeout(debounceTimer);
  }
  if (activeController) {
    activeController.abort();
  }
  debounceTimer = setTimeout(() => {
    debounceTimer = null;
    void playTTS(text, options);
  }, delayMs);
}
