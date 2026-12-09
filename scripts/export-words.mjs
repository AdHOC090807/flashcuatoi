import 'fake-indexeddb/auto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { createServer } from 'vite';

export async function buildWordsList() {
  const vite = await createServer({
    server: { middlewareMode: true, hmr: false },
    appType: 'custom',
    optimizeDeps: { noDiscovery: true },
    logLevel: 'silent',
  });

  try {
    const seedMod = await vite.ssrLoadModule('/src/db/seed.ts');
    const minnaMod = await vite.ssrLoadModule('/src/db/minnaN4Data.ts');

    const enCards = (seedMod.SAMPLE_WORDS || []).map((word, index) => ({
      id: `card_seed_${index + 1}`,
      text: String(word.term || '').trim(),
      lang: 'en-US',
      deckId: seedMod.SAMPLE_DECK_ID,
    }));

    const jaSampleCards = seedMod.buildJapaneseSampleCards(1_700_000_000_000).map((card) => ({
      id: card.id,
      text: String(card.kana || card.term || '').trim(),
      lang: 'ja-JP',
      deckId: card.deckId,
      lesson: card.lesson,
    }));

    const minnaN4Cards = minnaMod
      .buildMinnaN4Cards(minnaMod.MINNA_N4_TUPLES, 1_700_000_000_000)
      .map((card) => ({
        id: card.id,
        text: String(card.kana || card.term || '').trim(),
        lang: 'ja-JP',
        deckId: card.deckId,
        lesson: card.lesson,
      }));

    const combined = [...enCards, ...jaSampleCards, ...minnaN4Cards].filter(
      (entry) => entry.id && entry.text
    );

    const seen = new Set();
    const deduped = [];
    for (const item of combined) {
      if (seen.has(item.id)) {
        throw new Error(`Duplicate word id detected while exporting words.json: ${item.id}`);
      }
      seen.add(item.id);
      deduped.push(item);
    }

    return deduped;
  } finally {
    await vite.close();
  }
}

async function main() {
  const outArgIndex = process.argv.indexOf('--out');
  const outPath =
    outArgIndex !== -1 && process.argv[outArgIndex + 1]
      ? path.resolve(process.argv[outArgIndex + 1])
      : path.resolve(process.cwd(), 'words.json');

  const words = await buildWordsList();
  await fs.writeFile(outPath, `${JSON.stringify(words, null, 2)}\n`, 'utf8');
  console.log(`Exported ${words.length} words to ${outPath}`);
}

const isEntry =
  typeof process !== 'undefined' &&
  Array.isArray(process.argv) &&
  process.argv[1] &&
  pathToFileURL(path.resolve(process.argv[1])).href === import.meta.url;

if (isEntry) {
  main().catch((err) => {
    console.error('Failed to export words.json:', err);
    process.exit(1);
  });
}
