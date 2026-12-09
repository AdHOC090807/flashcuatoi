import * as wanakana from 'wanakana';
import { createInitialSRSFields } from '@/features/srs/sm2';
import type { Card, JapaneseWordType, VerbForms } from '@/types';

export const MINNA_N4_DECK_ID = 'deck_minna_n4_26_50';

export type VerbGroupTag = 'v1' | 'v2' | 'v3' | 'none';

/**
 * Compact tuple definition for each Minna no Nihongo N4 (2nd Edition, Lessons 26-50) entry:
 * [lesson, kana, kanji, wordType, meaning, meta?, example?, exampleTranslation?]
 * - When wordType === 'verb', meta starts with 'v1' | 'v2' | 'v3' | 'none', optionally followed by '|note'.
 * - For non-verbs, meta is optional usage notes (e.g. particle hints or grammar notes).
 */
export type MinnaN4Tuple = readonly [
  lesson: number,
  kana: string,
  kanji: string,
  wordType: JapaneseWordType,
  meaning: string,
  meta?: string,
  example?: string,
  exampleTranslation?: string,
];

interface ConjugationInfo {
  dictForm?: string;
  verbForms?: VerbForms;
  groupLabel?: string;
  extraNote?: string;
}

const SPECIAL_VERB_CONJUGATIONS: Record<string, { dict: string; forms: VerbForms }> = {
  いきます: {
    dict: 'いく',
    forms: { masu: 'いきます', te: 'いって', ta: 'いった', nai: 'いかない' },
  },
  もっていきます: {
    dict: 'もっていく',
    forms: {
      masu: 'もっていきます',
      te: 'もっていって',
      ta: 'もっていった',
      nai: 'もっていかない',
    },
  },
  つれていきます: {
    dict: 'つれていく',
    forms: {
      masu: 'つれていきます',
      te: 'つれていって',
      ta: 'つれていった',
      nai: 'つれていかない',
    },
  },
  あります: {
    dict: 'ある',
    forms: { masu: 'あります', te: 'あって', ta: 'あった', nai: 'ない' },
  },
  いらっしゃいます: {
    dict: 'いらっしゃる',
    forms: {
      masu: 'いらっしゃいます',
      te: 'いらっしゃって',
      ta: 'いらっしゃった',
      nai: 'いらっしゃらない',
    },
  },
  おっしゃいます: {
    dict: 'おっしゃる',
    forms: {
      masu: 'おっしゃいます',
      te: 'おっしゃって',
      ta: 'おっしゃった',
      nai: 'おっしゃらない',
    },
  },
  くださいます: {
    dict: 'くださる',
    forms: { masu: 'くださいます', te: 'くださって', ta: 'くださった', nai: 'くださらない' },
  },
  なさいます: {
    dict: 'なさる',
    forms: { masu: 'なさいます', te: 'なさって', ta: 'なさった', nai: 'なさらない' },
  },
  ございます: {
    dict: 'ござる',
    forms: { masu: 'ございます', te: 'ござって', ta: 'ござった', nai: 'ござらない' },
  },
};

const GODAN_ENDING_MAP: Record<string, { te: string; ta: string; nai: string; dict: string }> = {
  い: { te: 'って', ta: 'った', nai: 'わない', dict: 'う' },
  ち: { te: 'って', ta: 'った', nai: 'たない', dict: 'つ' },
  り: { te: 'って', ta: 'った', nai: 'らない', dict: 'る' },
  み: { te: 'んで', ta: 'んだ', nai: 'まない', dict: 'む' },
  び: { te: 'んで', ta: 'んだ', nai: 'ばない', dict: 'ぶ' },
  に: { te: 'んで', ta: 'んだ', nai: 'なない', dict: 'ぬ' },
  き: { te: 'いて', ta: 'いた', nai: 'かない', dict: 'く' },
  ぎ: { te: 'いで', ta: 'いだ', nai: 'がない', dict: 'ぐ' },
  し: { te: 'して', ta: 'した', nai: 'さない', dict: 'す' },
};

/**
 * Derive dictionary form and { masu, te, ta, nai } forms from a polite -masu verb entry.
 */
export function conjugateMinnaMasuVerb(kana: string, meta?: string): ConjugationInfo {
  const [groupRaw, ...restNotes] = (meta ?? '').split('|');
  const extraNote = restNotes.join('|').trim() || undefined;
  const group = (groupRaw.trim() as VerbGroupTag) || 'none';

  if (group === 'none' || !kana.endsWith('ます')) {
    return { extraNote: meta?.trim() || undefined };
  }

  const normalized = kana.replace(/\s+/g, '');
  const special = SPECIAL_VERB_CONJUGATIONS[normalized];
  if (special) {
    return {
      dictForm: special.dict,
      verbForms: special.forms,
      groupLabel: group === 'v1' ? 'Nhóm I' : group === 'v2' ? 'Nhóm II' : 'Nhóm III',
      extraNote,
    };
  }

  const stem = normalized.slice(0, -2); // strip ます

  if (group === 'v2') {
    return {
      dictForm: `${stem}る`,
      verbForms: {
        masu: normalized,
        te: `${stem}て`,
        ta: `${stem}た`,
        nai: `${stem}ない`,
      },
      groupLabel: 'Nhóm II',
      extraNote,
    };
  }

  if (group === 'v3') {
    if (normalized.endsWith('きます')) {
      const prefix = normalized.slice(0, -3);
      return {
        dictForm: `${prefix}くる`,
        verbForms: {
          masu: normalized,
          te: `${prefix}きて`,
          ta: `${prefix}きた`,
          nai: `${prefix}こない`,
        },
        groupLabel: 'Nhóm III',
        extraNote,
      };
    }
    if (normalized.endsWith('します')) {
      const prefix = normalized.slice(0, -3);
      return {
        dictForm: `${prefix}する`,
        verbForms: {
          masu: normalized,
          te: `${prefix}して`,
          ta: `${prefix}した`,
          nai: `${prefix}しない`,
        },
        groupLabel: 'Nhóm III',
        extraNote,
      };
    }
    return { groupLabel: 'Nhóm III', extraNote };
  }

  // Group I (Godan)
  const lastChar = stem.slice(-1);
  const head = stem.slice(0, -1);
  const rule = GODAN_ENDING_MAP[lastChar];
  if (!rule) {
    return { groupLabel: 'Nhóm I', extraNote };
  }

  return {
    dictForm: `${head}${rule.dict}`,
    verbForms: {
      masu: normalized,
      te: `${head}${rule.te}`,
      ta: `${head}${rule.ta}`,
      nai: `${head}${rule.nai}`,
    },
    groupLabel: 'Nhóm I',
    extraNote,
  };
}

function buildRomaji(kana: string): string {
  return wanakana.toRomaji(kana.trim()).replace(/\s+/g, ' ').trim();
}

export function buildMinnaN4Cards(entries: ReadonlyArray<MinnaN4Tuple>, now = Date.now()): Card[] {
  return entries.map((entry, index) => {
    const [lesson, rawKana, rawKanji, wordType, meaning, meta, example, exampleTranslation] = entry;
    const kana = rawKana.trim();
    const kanji = rawKanji.trim() || undefined;
    const romaji = buildRomaji(kana);

    let verbForms: VerbForms | undefined;
    let notes = '';

    if (wordType === 'verb') {
      const info = conjugateMinnaMasuVerb(kana, meta);
      verbForms = info.verbForms;
      const parts: string[] = [];
      if (info.groupLabel) parts.push(info.groupLabel);
      if (info.dictForm) parts.push(`Thể từ điển: ${info.dictForm}`);
      if (info.extraNote) parts.push(info.extraNote);
      notes = parts.join(' • ');
    } else if (meta) {
      notes = meta.trim();
    }

    const tags = [`minna-n4`, `bai-${lesson}`, wordType];
    if (/^[\u30A0-\u30FFー\s]+$/.test(kana)) {
      tags.push('katakana');
    }

    return {
      id: `card_n4_l${lesson}_${index + 1}`,
      deckId: MINNA_N4_DECK_ID,
      term: kana,
      meaning: meaning.trim(),
      phonetic: romaji,
      partOfSpeech: wordType,
      example: example?.trim() || '',
      exampleTranslation: exampleTranslation?.trim() || '',
      notes,
      imageUrl: '',
      tags,
      kana,
      romaji,
      kanji,
      wordType,
      lesson,
      verbForms,
      ...createInitialSRSFields(now + index),
      createdAt: now + index,
      updatedAt: now + index,
    };
  });
}
