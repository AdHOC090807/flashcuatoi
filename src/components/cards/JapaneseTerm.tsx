import { memo } from 'react';
import { getDisplayKana, segmentKanjiFurigana } from '@/features/japanese';
import { cn } from '@/lib/utils';
import type { Card } from '@/types';

interface JapaneseTermProps {
  card: Pick<Card, 'term' | 'kana' | 'kanji'>;
  showKanji?: boolean;
  className?: string;
}

export const JapaneseTerm = memo(function JapaneseTerm({
  card,
  showKanji = true,
  className,
}: JapaneseTermProps) {
  const kana = getDisplayKana(card);

  if (showKanji && card.kanji?.trim()) {
    const segments = segmentKanjiFurigana(card.kanji, kana);
    return (
      <span lang="ja" className={cn('font-jp inline-block leading-[1.85]', className)}>
        {segments.map((seg, idx) =>
          seg.furigana ? (
            <ruby key={`${seg.text}-${idx}`}>
              {seg.text}
              <rp>(</rp>
              <rt className="text-[0.52em] font-normal leading-none text-muted-foreground select-none">
                {seg.furigana}
              </rt>
              <rp>)</rp>
            </ruby>
          ) : (
            <span key={`${seg.text}-${idx}`}>{seg.text}</span>
          )
        )}
      </span>
    );
  }

  return (
    <span lang="ja" className={cn('font-jp', className)}>
      {kana}
    </span>
  );
});
