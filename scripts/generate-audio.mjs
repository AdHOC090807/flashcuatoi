import fs from 'node:fs/promises';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

export const DEFAULT_VOICE_ID = '21m00Tcm4TlvDq8ikWAM';
export const DEFAULT_MODEL_ID = 'eleven_multilingual_v2';
export const DEFAULT_OUTPUT_FORMAT = 'mp3_44100_128';

/**
 * Load key=value pairs from .env / .env.local if present, without overriding existing env vars.
 */
export async function loadEnvFileIfPresent(cwd = process.cwd(), env = process.env) {
  for (const filename of ['.env.local', '.env']) {
    const filePath = path.join(cwd, filename);
    let content = '';
    try {
      content = await fs.readFile(filePath, 'utf8');
    } catch {
      continue;
    }

    for (const rawLine of content.split(/\r?\n/)) {
      const line = rawLine.trim();
      if (!line || line.startsWith('#')) continue;
      const eqIdx = line.indexOf('=');
      if (eqIdx <= 0) continue;
      const key = line.slice(0, eqIdx).trim();
      let value = line.slice(eqIdx + 1).trim();
      if (
        (value.startsWith('"') && value.endsWith('"')) ||
        (value.startsWith("'") && value.endsWith("'"))
      ) {
        value = value.slice(1, -1);
      }
      if (key && !(key in env)) {
        env[key] = value;
      }
    }
  }
}

/**
 * Validate and normalize an entry id so it safely maps to `<outDir>/<id>.mp3`.
 */
export function sanitizeAudioId(rawId) {
  const id = String(rawId ?? '').trim();
  if (!id) {
    throw new Error('Word entry has an empty id');
  }
  if (id.includes('/') || id.includes('\\') || id.includes('..') || id.includes('\0')) {
    throw new Error(`Unsafe word id "${id}": must not contain path separators or ".."`);
  }
  if (!/^[A-Za-z0-9._-]+$/.test(id)) {
    throw new Error(`Invalid word id "${id}": use only ASCII letters, digits, ".", "_", or "-"`);
  }
  return id;
}

/**
 * Normalize raw parsed words.json (supports flat array, { words }, { cards }, or { lessons }).
 */
export function parseWordsInput(parsed) {
  let rawEntries = [];
  if (Array.isArray(parsed)) {
    rawEntries = parsed;
  } else if (parsed && typeof parsed === 'object') {
    if (Array.isArray(parsed.words)) {
      rawEntries = parsed.words;
    } else if (Array.isArray(parsed.cards)) {
      rawEntries = parsed.cards;
    } else if (Array.isArray(parsed.lessons)) {
      for (const lesson of parsed.lessons) {
        if (lesson && Array.isArray(lesson.words)) {
          rawEntries.push(...lesson.words);
        } else if (lesson && Array.isArray(lesson.cards)) {
          rawEntries.push(...lesson.cards);
        }
      }
    } else if (Array.isArray(parsed.decks)) {
      for (const deck of parsed.decks) {
        if (deck && Array.isArray(deck.cards)) {
          rawEntries.push(...deck.cards);
        } else if (deck && Array.isArray(deck.words)) {
          rawEntries.push(...deck.words);
        }
      }
    }
  }

  if (!Array.isArray(rawEntries)) {
    throw new Error('words.json must contain an array of { id, text } objects');
  }

  const seenIds = new Set();
  const normalized = [];

  for (let i = 0; i < rawEntries.length; i++) {
    const item = rawEntries[i];
    if (!item || typeof item !== 'object') {
      throw new Error(`Entry at index ${i} must be an object with { id, text }`);
    }
    const id = sanitizeAudioId(item.id);
    const text = String(item.text ?? item.kana ?? item.term ?? '').trim();
    if (!text) {
      throw new Error(`Entry "${id}" at index ${i} has empty text`);
    }
    if (seenIds.has(id)) {
      throw new Error(`Duplicate id "${id}" found in words.json`);
    }
    seenIds.add(id);

    normalized.push({
      id,
      text,
      lang: typeof item.lang === 'string' ? item.lang.trim() : undefined,
      voiceId: typeof item.voiceId === 'string' ? item.voiceId.trim() : undefined,
    });
  }

  return normalized;
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function fileExistsNonEmpty(filePath) {
  try {
    const stat = await fs.stat(filePath);
    return stat.isFile() && stat.size > 0;
  } catch {
    return false;
  }
}

function parseErrorMessage(rawText, status) {
  if (!rawText) return `HTTP ${status}`;
  try {
    const json = JSON.parse(rawText);
    const detail = json?.detail;
    if (typeof detail === 'string') return detail;
    if (detail && typeof detail.message === 'string') {
      return detail.status ? `${detail.status}: ${detail.message}` : detail.message;
    }
    if (typeof json?.message === 'string') return json.message;
  } catch {
    // plain text fallback
  }
  return rawText.slice(0, 200);
}

export async function synthesizeElevenLabsAudio({
  text,
  apiKey,
  voiceId = DEFAULT_VOICE_ID,
  modelId = DEFAULT_MODEL_ID,
  outputFormat = DEFAULT_OUTPUT_FORMAT,
  fetchImpl = globalThis.fetch,
  maxRetries = 3,
}) {
  if (typeof fetchImpl !== 'function') {
    throw new Error('fetch implementation is required');
  }

  const endpoint = `https://api.elevenlabs.io/v1/text-to-speech/${encodeURIComponent(voiceId)}?output_format=${encodeURIComponent(outputFormat)}`;
  let attempt = 0;

  while (true) {
    attempt += 1;
    const response = await fetchImpl(endpoint, {
      method: 'POST',
      headers: {
        'xi-api-key': apiKey,
        'Content-Type': 'application/json',
        Accept: 'audio/mpeg',
      },
      body: JSON.stringify({
        text: text.slice(0, 500),
        model_id: modelId,
      }),
    });

    if (response.ok) {
      const buffer = Buffer.from(await response.arrayBuffer());
      if (buffer.length === 0) {
        throw new Error('ElevenLabs returned an empty audio file');
      }
      return buffer;
    }

    const rawErr = await response.text().catch(() => '');
    const message = parseErrorMessage(rawErr, response.status);
    const isAuthOrBilling =
      response.status === 401 || response.status === 402 || response.status === 403;
    const isRetryable = !isAuthOrBilling && (response.status === 429 || response.status >= 500);

    if (isRetryable && attempt <= maxRetries) {
      const retryAfterSec = Number(response.headers?.get?.('Retry-After'));
      const waitMs =
        Number.isFinite(retryAfterSec) && retryAfterSec > 0
          ? retryAfterSec * 1000
          : Math.min(10_000, 1000 * Math.pow(2, attempt - 1));
      await sleep(waitMs);
      continue;
    }

    const err = new Error(`ElevenLabs API error (${response.status}): ${message}`);
    err.status = response.status;
    err.fatal = isAuthOrBilling;
    throw err;
  }
}

export async function runGenerateAudio(options = {}) {
  const {
    inputFile = path.resolve(process.cwd(), 'words.json'),
    outputDir = path.resolve(process.cwd(), 'public', 'audio'),
    apiKey = process.env.ELEVENLABS_API_KEY || '',
    voiceId = process.env.ELEVENLABS_VOICE_ID || DEFAULT_VOICE_ID,
    voiceIdJa = process.env.ELEVENLABS_VOICE_ID_JA || '',
    voiceIdEn = process.env.ELEVENLABS_VOICE_ID_EN || '',
    modelId = process.env.ELEVENLABS_MODEL_ID || DEFAULT_MODEL_ID,
    outputFormat = process.env.ELEVENLABS_OUTPUT_FORMAT || DEFAULT_OUTPUT_FORMAT,
    concurrency = 1,
    delayMs = 200,
    maxRetries = 3,
    force = false,
    dryRun = false,
    fetchImpl = globalThis.fetch,
    logger = console,
  } = options;

  if (!dryRun && !apiKey.trim()) {
    throw new Error(
      'Missing ELEVENLABS_API_KEY environment variable. Set ELEVENLABS_API_KEY before running this script.'
    );
  }

  const rawJson = await fs.readFile(inputFile, 'utf8');
  const words = parseWordsInput(JSON.parse(rawJson));
  await fs.mkdir(outputDir, { recursive: true });

  const stats = {
    total: words.length,
    generated: 0,
    skipped: 0,
    failed: 0,
    errors: [],
  };

  let cursor = 0;
  let abortedFatal = null;

  const pickVoiceForEntry = (entry) => {
    if (entry.voiceId) return entry.voiceId;
    if (entry.lang?.toLowerCase().startsWith('ja') && voiceIdJa) return voiceIdJa;
    if (entry.lang?.toLowerCase().startsWith('en') && voiceIdEn) return voiceIdEn;
    return voiceId;
  };

  async function worker() {
    while (true) {
      if (abortedFatal) return;
      const idx = cursor;
      cursor += 1;
      if (idx >= words.length) return;

      const entry = words[idx];
      const targetPath = path.join(outputDir, `${entry.id}.mp3`);
      const prefix = `[${idx + 1}/${words.length}]`;

      if (!force && (await fileExistsNonEmpty(targetPath))) {
        stats.skipped += 1;
        logger.log(`${prefix} SKIP ${entry.id}.mp3 (already exists)`);
        continue;
      }

      if (dryRun) {
        stats.generated += 1;
        logger.log(`${prefix} DRY  ${entry.id}.mp3 <- "${entry.text}"`);
        continue;
      }

      const tmpPath = `${targetPath}.tmp`;
      try {
        const audioBuffer = await synthesizeElevenLabsAudio({
          text: entry.text,
          apiKey: apiKey.trim(),
          voiceId: pickVoiceForEntry(entry),
          modelId,
          outputFormat,
          fetchImpl,
          maxRetries,
        });

        await fs.writeFile(tmpPath, audioBuffer);
        await fs.rename(tmpPath, targetPath);
        stats.generated += 1;
        logger.log(`${prefix} DONE ${entry.id}.mp3 (${audioBuffer.length} bytes)`);
      } catch (err) {
        await fs.rm(tmpPath, { force: true }).catch(() => {});
        stats.failed += 1;
        const msg = err instanceof Error ? err.message : String(err);
        stats.errors.push({ id: entry.id, error: msg });
        logger.error(`${prefix} FAIL ${entry.id}: ${msg}`);
        if (err && typeof err === 'object' && 'fatal' in err && err.fatal) {
          abortedFatal = err;
          return;
        }
      }

      if (delayMs > 0) {
        await sleep(delayMs);
      }
    }
  }

  const workerCount = Math.max(1, Math.min(10, Number(concurrency) || 1));
  await Promise.all(Array.from({ length: workerCount }, () => worker()));

  if (abortedFatal) {
    throw abortedFatal;
  }

  return stats;
}

function parseCliArgs(argv) {
  const args = {};
  for (let i = 0; i < argv.length; i++) {
    const token = argv[i];
    if (token === '--input' && argv[i + 1]) args.inputFile = path.resolve(argv[++i]);
    else if (token === '--out' && argv[i + 1]) args.outputDir = path.resolve(argv[++i]);
    else if (token === '--voice' && argv[i + 1]) args.voiceId = argv[++i];
    else if (token === '--model' && argv[i + 1]) args.modelId = argv[++i];
    else if (token === '--concurrency' && argv[i + 1]) args.concurrency = Number(argv[++i]);
    else if (token === '--delay' && argv[i + 1]) args.delayMs = Number(argv[++i]);
    else if (token === '--retries' && argv[i + 1]) args.maxRetries = Number(argv[++i]);
    else if (token === '--force') args.force = true;
    else if (token === '--dry-run') args.dryRun = true;
  }
  return args;
}

async function main() {
  await loadEnvFileIfPresent();
  const cli = parseCliArgs(process.argv.slice(2));
  const outputDir =
    cli.outputDir ||
    (process.env.AUDIO_OUT_DIR
      ? path.resolve(process.env.AUDIO_OUT_DIR)
      : path.resolve(process.cwd(), 'public', 'audio'));
  const inputFile =
    cli.inputFile ||
    (process.env.WORDS_FILE
      ? path.resolve(process.env.WORDS_FILE)
      : path.resolve(process.cwd(), 'words.json'));

  console.log(`Reading words from: ${inputFile}`);
  console.log(`Writing mp3 files to: ${outputDir}`);

  const stats = await runGenerateAudio({
    ...cli,
    inputFile,
    outputDir,
  });

  console.log(
    `Finished: ${stats.generated} generated, ${stats.skipped} skipped, ${stats.failed} failed (total ${stats.total}).`
  );
  if (stats.failed > 0) {
    process.exitCode = 1;
  }
}

const isEntry =
  typeof process !== 'undefined' &&
  Array.isArray(process.argv) &&
  process.argv[1] &&
  pathToFileURL(path.resolve(process.argv[1])).href === import.meta.url;

if (isEntry) {
  main().catch((err) => {
    console.error(err instanceof Error ? err.message : String(err));
    process.exit(1);
  });
}
