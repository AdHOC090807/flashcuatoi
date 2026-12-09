import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  parseWordsInput,
  runGenerateAudio,
  sanitizeAudioId,
} from '../../scripts/generate-audio.mjs';

const tempDirs: string[] = [];

async function makeTempDir() {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'lexicards-audio-'));
  tempDirs.push(dir);
  return dir;
}

afterEach(async () => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop();
    if (dir) {
      await fs.rm(dir, { recursive: true, force: true });
    }
  }
});

describe('words.json and ElevenLabs static audio generator script', () => {
  it('validates the repository words.json covers English, N5 starter, and all 25 Minna N4 lessons', async () => {
    const raw = await fs.readFile(path.resolve(process.cwd(), 'words.json'), 'utf8');
    const entries = parseWordsInput(JSON.parse(raw));
    expect(entries.length).toBeGreaterThanOrEqual(950);

    const ids = new Set(entries.map((e) => e.id));
    expect(ids.size).toBe(entries.length);
    expect(ids.has('card_seed_1')).toBe(true);
    expect(ids.has('card_ja_seed_1')).toBe(true);
    expect(ids.has('card_n4_l26_1')).toBe(true);
    expect(ids.has('card_n4_l50_912')).toBe(true);
  });

  it('parses multi-lesson JSON inputs and rejects unsafe ids', () => {
    const parsed = parseWordsInput({
      lessons: [
        { lesson: 26, words: [{ id: 'w1', text: 'みます' }] },
        { lesson: 27, words: [{ id: 'w2', text: 'かいます' }] },
      ],
    });
    expect(parsed.map((p) => p.id)).toEqual(['w1', 'w2']);

    expect(() => sanitizeAudioId('../outside')).toThrow(/Unsafe word id/i);
    expect(() => sanitizeAudioId('')).toThrow(/empty id/i);
  });

  it('requires ELEVENLABS_API_KEY and generates missing mp3s while skipping existing files', async () => {
    const workDir = await makeTempDir();
    const wordsFile = path.join(workDir, 'words.json');
    const audioDir = path.join(workDir, 'audio');
    await fs.mkdir(audioDir, { recursive: true });

    await fs.writeFile(
      wordsFile,
      JSON.stringify([
        { id: 'word_existing', text: 'ありがとう' },
        { id: 'word_new', text: 'おはよう' },
      ]),
      'utf8'
    );

    const existingBytes = Buffer.from([0x49, 0x44, 0x33, 0x03, 0x00]);
    await fs.writeFile(path.join(audioDir, 'word_existing.mp3'), existingBytes);

    const prevKey = process.env.ELEVENLABS_API_KEY;
    delete process.env.ELEVENLABS_API_KEY;
    await expect(
      runGenerateAudio({
        inputFile: wordsFile,
        outputDir: audioDir,
        apiKey: '',
        delayMs: 0,
      })
    ).rejects.toThrow(/ELEVENLABS_API_KEY/i);
    if (prevKey !== undefined) {
      process.env.ELEVENLABS_API_KEY = prevKey;
    }

    const generatedBytes = new Uint8Array([0xff, 0xfb, 0x90, 0x64]).buffer;
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(generatedBytes, {
        status: 200,
        headers: { 'Content-Type': 'audio/mpeg' },
      })
    );

    const stats = await runGenerateAudio({
      inputFile: wordsFile,
      outputDir: audioDir,
      apiKey: 'test-env-api-key',
      delayMs: 0,
      fetchImpl: fetchMock as unknown as typeof fetch,
      logger: { log: () => {}, error: () => {} },
    });

    expect(stats).toEqual({
      total: 2,
      generated: 1,
      skipped: 1,
      failed: 0,
      errors: [],
    });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [reqUrl, reqInit] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(reqUrl).toContain('https://api.elevenlabs.io/v1/text-to-speech/');
    expect((reqInit.headers as Record<string, string>)['xi-api-key']).toBe('test-env-api-key');

    const savedNew = await fs.readFile(path.join(audioDir, 'word_new.mp3'));
    expect(Buffer.compare(savedNew, Buffer.from(generatedBytes))).toBe(0);

    // Existing file was left untouched
    const savedExisting = await fs.readFile(path.join(audioDir, 'word_existing.mp3'));
    expect(Buffer.compare(savedExisting, existingBytes)).toBe(0);

    // Re-running skips both without any API calls
    const stats2 = await runGenerateAudio({
      inputFile: wordsFile,
      outputDir: audioDir,
      apiKey: 'test-env-api-key',
      delayMs: 0,
      fetchImpl: fetchMock as unknown as typeof fetch,
      logger: { log: () => {}, error: () => {} },
    });
    expect(stats2.skipped).toBe(2);
    expect(stats2.generated).toBe(0);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
});
