/// <reference types="vite/client" />

interface ImportMetaEnv {
  readonly VITE_TTS_PROXY_URL?: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}

declare module 'virtual:static-audio-ids' {
  export const STATIC_AUDIO_IDS: readonly string[];
}
