export const DEFAULT_VOICE_ID: string;
export const DEFAULT_MODEL_ID: string;
export const DEFAULT_OUTPUT_FORMAT: string;

export interface WordAudioEntry {
  id: string;
  text: string;
  lang?: string;
  voiceId?: string;
}

export interface GenerateAudioOptions {
  inputFile?: string;
  outputDir?: string;
  apiKey?: string;
  voiceId?: string;
  voiceIdJa?: string;
  voiceIdEn?: string;
  modelId?: string;
  outputFormat?: string;
  concurrency?: number;
  delayMs?: number;
  maxRetries?: number;
  force?: boolean;
  dryRun?: boolean;
  fetchImpl?: typeof fetch;
  logger?: Pick<Console, 'log' | 'error'>;
}

export interface GenerateAudioStats {
  total: number;
  generated: number;
  skipped: number;
  failed: number;
  errors: Array<{ id: string; error: string }>;
}

export function loadEnvFileIfPresent(
  cwd?: string,
  env?: Record<string, string | undefined>
): Promise<void>;

export function sanitizeAudioId(rawId: unknown): string;

export function parseWordsInput(parsed: unknown): WordAudioEntry[];

export function synthesizeElevenLabsAudio(params: {
  text: string;
  apiKey: string;
  voiceId?: string;
  modelId?: string;
  outputFormat?: string;
  fetchImpl?: typeof fetch;
  maxRetries?: number;
}): Promise<Buffer>;

export function runGenerateAudio(options?: GenerateAudioOptions): Promise<GenerateAudioStats>;
