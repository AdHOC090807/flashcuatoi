import { beforeEach, describe, expect, it } from 'vitest';
import { db, DEFAULT_SETTINGS } from '@/db';
import {
  MINNA_N4_DECK_ID,
  MINNA_N4_TUPLES,
  buildMinnaN4Cards,
  conjugateMinnaMasuVerb,
} from '@/db/minnaN4Data';
import { recordCardReview, resetLessonProgress } from '@/db/actions';
import { ensureMinnaN4DeckAutoSeeded, seedDatabaseIfEmpty, seedMinnaN4Deck } from '@/db/seed';
import { DEFAULT_EASE_FACTOR } from '@/features/srs/sm2';
import type { Deck } from '@/types';

async function clearDatabase() {
  await db.transaction(
    'rw',
    [db.decks, db.cards, db.reviewLogs, db.settings, db.importHistory],
    async () => {
      await db.decks.clear();
      await db.cards.clear();
      await db.reviewLogs.clear();
      await db.settings.clear();
      await db.importHistory.clear();
    }
  );
}

describe('Minna no Nihongo N4 (2nd Edition, Lessons 26-50)', () => {
  beforeEach(async () => {
    await clearDatabase();
  });

  it('covers all 25 lessons from 26 to 50 with clean kana, romaji, meanings, and unique IDs', () => {
    const cards = buildMinnaN4Cards(MINNA_N4_TUPLES, 1_700_000_000_000);
    expect(cards.length).toBe(MINNA_N4_TUPLES.length);
    expect(cards.length).toBeGreaterThanOrEqual(1300);

    const lessons = new Set(cards.map((c) => c.lesson));
    for (let lesson = 26; lesson <= 50; lesson++) {
      expect(lessons.has(lesson)).toBe(true);
    }
    expect(lessons.size).toBe(25);

    const ids = new Set<string>();
    for (const card of cards) {
      expect(ids.has(card.id)).toBe(false);
      ids.add(card.id);

      expect(card.deckId).toBe(MINNA_N4_DECK_ID);
      expect(card.kana).toBeTruthy();
      expect(card.term).toBe(card.kana);
      expect(card.kana).not.toMatch(/[〜~[\]()（）]/);
      expect(card.romaji).toBeTruthy();
      expect(card.meaning.trim().length).toBeGreaterThan(0);
      expect(card.lesson).toBeGreaterThanOrEqual(26);
      expect(card.lesson).toBeLessThanOrEqual(50);
      expect(card.status).toBe('new');
      expect(card.repetitions).toBe(0);
    }

    const kanas = new Set(cards.map((c) => c.kana));
    // 2nd Edition modernized terms should exist and deprecated 1st Ed ワープロ should be absent
    expect(kanas.has('インターネット')).toBe(true);
    expect(kanas.has('チーム')).toBe(true);
    expect(kanas.has('インフルエンザ')).toBe(true);
    expect(kanas.has('ストレス')).toBe(true);
    expect(kanas.has('ペット')).toBe(true);
    expect(kanas.has('マンション')).toBe(true);
    expect(kanas.has('えいがかん')).toBe(true);
    expect(kanas.has('ワープロ')).toBe(false);
  });

  it('correctly derives dictionary, masu, te, ta, and nai forms across verb groups and honorifics', () => {
    const godan = conjugateMinnaMasuVerb('さがします', 'v1|tìm kiếm');
    expect(godan.groupLabel).toBe('Nhóm I');
    expect(godan.dictForm).toBe('さがす');
    expect(godan.verbForms).toEqual({
      masu: 'さがします',
      te: 'さがして',
      ta: 'さがした',
      nai: 'さがさない',
    });

    const specialIku = conjugateMinnaMasuVerb('つれていきます', 'v1');
    expect(specialIku.dictForm).toBe('つれていく');
    expect(specialIku.verbForms?.te).toBe('つれていって');

    const ichidan = conjugateMinnaMasuVerb('しらべます', 'v2');
    expect(ichidan.groupLabel).toBe('Nhóm II');
    expect(ichidan.dictForm).toBe('しらべる');
    expect(ichidan.verbForms).toEqual({
      masu: 'しらべます',
      te: 'しらべて',
      ta: 'しらべた',
      nai: 'しらべない',
    });

    const suru = conjugateMinnaMasuVerb('あんないします', 'v3');
    expect(suru.groupLabel).toBe('Nhóm III');
    expect(suru.dictForm).toBe('あんないする');
    expect(suru.verbForms?.nai).toBe('あんないしない');

    const honorific = conjugateMinnaMasuVerb('いらっしゃいます', 'v1');
    expect(honorific.dictForm).toBe('いらっしゃる');
    expect(honorific.verbForms).toEqual({
      masu: 'いらっしゃいます',
      te: 'いらっしゃって',
      ta: 'いらっしゃった',
      nai: 'いらっしゃらない',
    });

    const noneVerb = conjugateMinnaMasuVerb('みえます', 'none|tự động từ');
    expect(noneVerb.verbForms).toBeUndefined();
    expect(noneVerb.extraNote).toBe('none|tự động từ');
  });

  it('auto-seeds N4 on empty DB, upgrades existing DB once, and respects manual deletion afterwards', async () => {
    // 1. Fresh DB install
    const freshSeeded = await seedDatabaseIfEmpty();
    expect(freshSeeded).toBe(true);

    const n4Deck = await db.decks.get(MINNA_N4_DECK_ID);
    expect(n4Deck).toBeDefined();
    expect(n4Deck?.language).toBe('ja');
    expect(n4Deck?.name).toBe('Minna no Nihongo N4 (Bài 26–50)');
    const n4CardCount = await db.cards.where('deckId').equals(MINNA_N4_DECK_ID).count();
    expect(n4CardCount).toBe(MINNA_N4_TUPLES.length);
    expect((await db.settings.get('default'))?.n4DeckAutoSeeded).toBe(true);

    // 2. Simulate user deleting N4 deck -> reload should NOT resurrect it automatically
    await db.transaction('rw', db.decks, db.cards, async () => {
      await db.cards.where('deckId').equals(MINNA_N4_DECK_ID).delete();
      await db.decks.delete(MINNA_N4_DECK_ID);
    });
    const reloadSeeded = await seedDatabaseIfEmpty();
    expect(reloadSeeded).toBe(false);
    expect(await db.decks.get(MINNA_N4_DECK_ID)).toBeUndefined();

    // 3. Manual add from Settings restores N4 deck, and second call is idempotent
    expect(await seedMinnaN4Deck()).toBe(true);
    expect(await db.decks.get(MINNA_N4_DECK_ID)).toBeDefined();
    expect(await seedMinnaN4Deck()).toBe(false);

    // 4. Preserves SM-2 progress if deck already exists with missing card recovered
    const firstCard = await db.cards.where('deckId').equals(MINNA_N4_DECK_ID).first();
    expect(firstCard).toBeDefined();
    if (firstCard) {
      await db.cards.update(firstCard.id, { repetitions: 4, interval: 15, status: 'review' });
      const lastCard = await db.cards.where('deckId').equals(MINNA_N4_DECK_ID).last();
      if (lastCard && lastCard.id !== firstCard.id) {
        await db.cards.delete(lastCard.id);
        expect(await seedMinnaN4Deck()).toBe(true);
        const restoredFirst = await db.cards.get(firstCard.id);
        expect(restoredFirst?.repetitions).toBe(4);
        expect(restoredFirst?.status).toBe('review');
        expect(await db.cards.where('deckId').equals(MINNA_N4_DECK_ID).count()).toBe(
          MINNA_N4_TUPLES.length
        );
      }
    }

    // 5. Existing pre-N4 user upgrade: DB has user deck + settings without n4DeckAutoSeeded
    await clearDatabase();
    const customDeck: Deck = {
      id: 'user_custom_deck',
      name: 'My Existing Deck',
      description: 'Pre-existing user deck',
      color: '#10b981',
      emoji: '🗂️',
      language: 'en',
      tags: [],
      createdAt: 1000,
      updatedAt: 1000,
    };
    await db.decks.put(customDeck);
    await db.settings.put({
      ...DEFAULT_SETTINGS,
      onboardingCompleted: true,
      n4DeckAutoSeeded: false,
    });

    const existingUserRes = await seedDatabaseIfEmpty();
    expect(existingUserRes).toBe(false);
    expect(await db.decks.get('user_custom_deck')).toBeDefined();
    expect(await db.decks.get(MINNA_N4_DECK_ID)).toBeDefined();
    expect((await db.settings.get('default'))?.n4DeckAutoSeeded).toBe(true);
    expect(await ensureMinnaN4DeckAutoSeeded()).toBe(false);
  });

  it('syncs newly added 2nd-edition cards and defaults untouched rate 1.0 to 0.8 on upgrade', async () => {
    // Seed initial N4 deck, simulate older catalog missing supplemental cards & untouched rate 1.0
    await seedMinnaN4Deck();
    const cards = await db.cards.where('deckId').equals(MINNA_N4_DECK_ID).toArray();
    const firstCard = cards.find((c) => c.id === 'card_n4_l26_1');
    expect(firstCard).toBeDefined();
    if (firstCard) {
      await db.cards.update(firstCard.id, { repetitions: 3, interval: 10, status: 'review' });
    }
    const supplementalIds = cards.slice(912).map((c) => c.id);
    expect(supplementalIds.length).toBeGreaterThan(350);
    await db.cards.bulkDelete(supplementalIds);

    await db.settings.put({
      ...DEFAULT_SETTINGS,
      n4DeckAutoSeeded: true,
      n4CatalogVersion: 1,
      ttsRate: 1.0,
      ttsRateDefaulted: false,
      kanjiDefaulted: true,
    });

    expect(await ensureMinnaN4DeckAutoSeeded()).toBe(true);
    const updatedSettings = await db.settings.get('default');
    expect(updatedSettings?.n4CatalogVersion).toBe(2);
    expect(updatedSettings?.ttsRate).toBe(0.8);
    expect(updatedSettings?.ttsRateDefaulted).toBe(true);
    expect(await db.cards.where('deckId').equals(MINNA_N4_DECK_ID).count()).toBe(
      MINNA_N4_TUPLES.length
    );
    expect((await db.cards.get('card_n4_l26_1'))?.repetitions).toBe(3);

    // Custom rate (not 1.0) must be preserved across upgrade, and deleted deck must stay deleted
    await clearDatabase();
    await db.settings.put({
      ...DEFAULT_SETTINGS,
      n4DeckAutoSeeded: true,
      n4CatalogVersion: 1,
      ttsRate: 1.2,
      ttsRateDefaulted: false,
      kanjiDefaulted: true,
    });
    expect(await ensureMinnaN4DeckAutoSeeded()).toBe(false);
    const preserved = await db.settings.get('default');
    expect(preserved?.ttsRate).toBe(1.2);
    expect(preserved?.ttsRateDefaulted).toBe(true);
    expect(await db.decks.get(MINNA_N4_DECK_ID)).toBeUndefined();
  });

  it('resets card SRS progress for a single lesson to 0 while keeping other lessons, review logs, and XP', async () => {
    await seedMinnaN4Deck();
    const allCards = await db.cards.where('deckId').equals(MINNA_N4_DECK_ID).toArray();
    const lesson26Cards = allCards.filter((c) => c.lesson === 26);
    const lesson27Card = allCards.find((c) => c.lesson === 27)!;
    expect(lesson26Cards.length).toBeGreaterThan(20);

    await recordCardReview(lesson26Cards[0], 3, 'flip', 1200);
    await recordCardReview(lesson26Cards[1], 1, 'flip', 900);
    await recordCardReview(lesson27Card, 4, 'flip', 1100);

    const beforeLogsCount = await db.reviewLogs.count();
    const beforeXp = (await db.settings.get('default'))?.xp ?? 0;
    expect(beforeLogsCount).toBe(3);
    expect(beforeXp).toBeGreaterThan(0);

    const resetCount = await resetLessonProgress(MINNA_N4_DECK_ID, 26, 2_000_000_000_000);
    expect(resetCount).toBe(lesson26Cards.length);

    const refreshedL26 = await db.cards
      .where('deckId')
      .equals(MINNA_N4_DECK_ID)
      .filter((c) => c.lesson === 26)
      .toArray();
    for (const card of refreshedL26) {
      expect(card.status).toBe('new');
      expect(card.repetitions).toBe(0);
      expect(card.interval).toBe(0);
      expect(card.lapses).toBe(0);
      expect(card.easeFactor).toBe(DEFAULT_EASE_FACTOR);
      expect(card.lastReviewedAt).toBeNull();
    }

    // Lesson 27 card, historical reviewLogs, and XP must remain intact
    const refreshedL27 = await db.cards.get(lesson27Card.id);
    expect(refreshedL27?.status).toBe('review');
    expect(refreshedL27?.repetitions).toBe(1);
    expect(await db.reviewLogs.count()).toBe(beforeLogsCount);
    expect((await db.settings.get('default'))?.xp).toBe(beforeXp);
  });
});
