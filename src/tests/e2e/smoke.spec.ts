import { expect, test } from '@playwright/test';

test.describe('LexiCards smoke tests', () => {
  test('loads seeded sample deck, dismisses tour, creates deck and studies flip mode', async ({
    page,
  }) => {
    const consoleErrors: string[] = [];
    page.on('console', (msg) => {
      if (msg.type() === 'error') {
        consoleErrors.push(msg.text());
      }
    });

    await page.goto('/');

    // Onboarding tour appears on first run
    await expect(page.getByText('Welcome to LexiCards!')).toBeVisible();
    await page.getByRole('button', { name: 'Skip' }).click();
    await expect(page.getByRole('dialog')).toBeHidden();

    // Sample deck should appear on dashboard
    await expect(page.getByText('Essential English → Vietnamese', { exact: true })).toBeVisible();

    // Navigate to Decks and create a new deck
    await page.getByRole('link', { name: 'Decks' }).first().click();
    await page.getByRole('button', { name: 'New Deck' }).click();
    await page.getByLabel('Deck Name *').fill('Travel Phrases');
    await page.getByRole('button', { name: 'Create' }).click();
    await expect(page.getByRole('heading', { name: 'Travel Phrases' })).toBeVisible();

    // Open sample deck and launch Flip study mode
    await page.getByText('Essential English → Vietnamese', { exact: true }).click();
    await page.getByRole('link', { name: 'Flip Card' }).click();

    // Flip card and rate Good
    await page.getByRole('button', { name: 'Show Answer', exact: true }).click();
    await page.getByRole('button', { name: /Good/ }).click();

    // Switch to Typing mode and check Settings & Import/Export & 404
    await page.getByRole('tab', { name: 'Typing' }).click();
    await expect(page.getByPlaceholder('Type your answer...')).toBeVisible();

    // Verify Japanese starter deck, lessons, romaji typing, and Kana Trainer
    await page.goto('/decks');
    await expect(page.getByText('Beginner Japanese → Vietnamese', { exact: true })).toBeVisible();
    await page.getByText('Beginner Japanese → Vietnamese', { exact: true }).click();
    await expect(page.getByText('Lessons', { exact: true })).toBeVisible();
    // Kanji + furigana should be enabled by default
    await expect(page.locator('ruby', { hasText: '食' }).first()).toBeVisible();
    await expect(page.locator('ruby rt', { hasText: 'た' }).first()).toBeVisible();

    await page.getByRole('link', { name: 'Typing' }).click();
    await expect(page.getByPlaceholder('e.g. たべる or taberu')).toBeVisible();

    // Verify Minna no Nihongo N4 (Lessons 26–50) deck, lesson badges, per-lesson random toggle, and TTS button in Flip mode
    await page.goto('/decks');
    await expect(page.getByText('Minna no Nihongo N4 (Bài 26–50)', { exact: true })).toBeVisible();
    await page.getByText('Minna no Nihongo N4 (Bài 26–50)', { exact: true }).click();
    await expect(page.getByRole('link', { name: /Lesson 26/ })).toBeVisible({ timeout: 10000 });
    await expect(page.getByRole('link', { name: /Lesson 50/ })).toBeVisible();
    await page.getByRole('button', { name: 'Random (by lesson)' }).click();
    await page.getByRole('link', { name: /Lesson 26/ }).click();
    await expect(page.getByRole('button', { name: 'Random (by lesson)' })).toHaveAttribute(
      'aria-pressed',
      'true'
    );
    // Lesson mode must include all cards in Lesson 26 (>20 daily limit)
    await expect(page.getByText(/\b(3[5-9]|[4-9]\d)\s+left\b/)).toBeVisible();
    // Calm default playback speed 0.8x with quick inline selector
    const speedSelect = page.getByRole('combobox', { name: /Playback Speed/i });
    await expect(speedSelect).toHaveValue('0.8');
    await speedSelect.selectOption('0.7');
    await expect(speedSelect).toHaveValue('0.7');
    await expect(page.getByRole('button', { name: 'Listen pronunciation' }).first()).toBeVisible();
    await page.getByRole('button', { name: 'Show Answer', exact: true }).click();
    await expect(page.getByRole('button', { name: 'Flip to Front', exact: true })).toBeVisible();
    // Rate Good once -> advances strictly by 1 card (2 / 47, 1 done), then Again once -> (3 / 47, 2 done)
    await page.getByRole('button', { name: /Good/ }).click();
    await expect(page.getByText('2 / 47')).toBeVisible();
    await expect(page.getByText('1 done')).toBeVisible();
    await page.getByRole('button', { name: /Again/ }).click();
    await expect(page.getByText('3 / 47')).toBeVisible();
    await expect(page.getByText('2 done')).toBeVisible();
    await page.getByRole('link', { name: 'Back' }).click();
    await expect(page).toHaveURL(/\/decks\/deck_minna_n4_26_50$/);
    const lesson26ResetBtn = page.getByRole('button', { name: 'Reset Lesson 26 progress to 0' });
    await expect(lesson26ResetBtn).toBeEnabled();
    await page.getByRole('link', { name: /Lesson 26.*2\/47/ }).scrollIntoViewIfNeeded();
    await lesson26ResetBtn.click();
    await expect(page.getByRole('heading', { name: 'Reset Lesson 26 to 0?' })).toBeVisible();
    await page.getByRole('button', { name: 'Reset', exact: true }).click();
    await expect(page).toHaveURL(/\/decks\/deck_minna_n4_26_50$/);
    await expect(page.getByRole('link', { name: /Lesson 26.*0\/47/ })).toBeVisible();
    await expect(lesson26ResetBtn).toBeDisabled();

    await page.goto('/kana');
    await expect(page.getByRole('heading', { name: 'Kana Trainer' })).toBeVisible();
    await expect(page.getByText('あ', { exact: true })).toBeVisible();

    await page.goto('/import-export');
    await expect(page.getByRole('heading', { name: 'Import & Export' })).toBeVisible();

    await page.goto('/settings');
    await expect(page.getByRole('heading', { name: 'Settings' })).toBeVisible();

    await page.goto('/non-existent-route');
    await expect(page.getByRole('heading', { name: '404' })).toBeVisible();

    expect(consoleErrors).toEqual([]);
  });

  test('renders cleanly across mobile (360px), tablet (768px), and desktop (1280px)', async ({
    page,
  }) => {
    await page.goto('/stats');
    await page.getByRole('button', { name: 'Skip' }).click();
    await expect(page.getByRole('dialog')).toBeHidden();

    for (const width of [360, 768, 1280]) {
      await page.setViewportSize({ width, height: 800 });
      await expect(page.getByRole('heading', { name: 'Learning Statistics' })).toBeVisible();
      const hasHorizontalOverflow = await page.evaluate(
        () => document.documentElement.scrollWidth > document.documentElement.clientWidth
      );
      expect(hasHorizontalOverflow).toBe(false);
    }

    await page.setViewportSize({ width: 360, height: 800 });
    await page.goto('/decks/deck_minna_n4_26_50');
    await expect(page.getByRole('button', { name: 'Reset Lesson 26 progress to 0' })).toBeVisible({
      timeout: 10000,
    });
    const deckOverflow = await page.evaluate(
      () => document.documentElement.scrollWidth > document.documentElement.clientWidth
    );
    expect(deckOverflow).toBe(false);
  });

  test('Quick Import by Paste creates deck, shows preview, saves, studies, and supports /import/paste at 360px', async ({
    page,
  }) => {
    const consoleErrors: string[] = [];
    page.on('console', (msg) => {
      if (msg.type() === 'error') {
        consoleErrors.push(msg.text());
      }
    });

    await page.goto('/decks');
    await page.getByRole('button', { name: 'Skip' }).click();
    await expect(page.getByRole('dialog')).toBeHidden();

    await page.getByRole('button', { name: 'Paste to create' }).click();
    const dialog = page.getByRole('dialog');
    await expect(dialog).toBeVisible();

    await dialog
      .locator('#paste-import-textarea')
      .fill('# Quick Paste E2E\nたべます - ăn\nのみます - uống\nおはよう - chào buổi sáng');

    // Debounced live preview (300ms) shows 3 valid rows
    await expect(dialog.getByText('3 valid, 0 duplicates, 0 errors')).toBeVisible();
    await expect(dialog.getByRole('button', { name: 'Import 3 cards' })).toBeEnabled();

    await dialog.getByRole('button', { name: 'Import 3 cards' }).click();
    await expect(dialog).toBeHidden();

    // New deck appears and opens cleanly for study
    await expect(page.getByRole('heading', { name: 'Quick Paste E2E' })).toBeVisible();
    await page.getByRole('heading', { name: 'Quick Paste E2E' }).click();
    await page.getByRole('link', { name: 'Flip Card' }).click();
    await page.getByRole('button', { name: 'Show Answer', exact: true }).click();
    await page.getByRole('button', { name: /Good/ }).click();

    // Standalone /import/paste route at 360px mobile viewport
    await page.setViewportSize({ width: 360, height: 800 });
    await page.goto('/import/paste');
    await expect(page.getByRole('heading', { name: 'Quick Import by Paste' })).toBeVisible();
    const hasMobileOverflow = await page.evaluate(
      () => document.documentElement.scrollWidth > document.documentElement.clientWidth
    );
    expect(hasMobileOverflow).toBe(false);

    expect(consoleErrors).toEqual([]);
  });

  test('swipe gestures at 390px: short drag springs back, swipe right rates Good and advances, and Undo restores', async ({
    page,
  }) => {
    const consoleErrors: string[] = [];
    page.on('console', (msg) => {
      if (msg.type() === 'error') {
        consoleErrors.push(msg.text());
      }
    });

    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto('/');
    await page.getByRole('button', { name: 'Skip' }).click();
    await expect(page.getByRole('dialog')).toBeHidden();

    // Open sample English deck -> Flip Card study mode
    await page.getByText('Essential English → Vietnamese', { exact: true }).click();
    await page.getByRole('link', { name: 'Flip Card' }).click();

    await expect(page.getByText('1 / 20')).toBeVisible();
    const activeCard = page.getByTestId('active-swipe-card').locator('[role="group"]');
    await expect(activeCard).toBeVisible();

    // Check responsive viewport across 390px, 768px, 1280px during study
    for (const width of [360, 768, 1280]) {
      await page.setViewportSize({ width, height: 800 });
      const overflow = await page.evaluate(
        () => document.documentElement.scrollWidth > document.documentElement.clientWidth
      );
      expect(overflow).toBe(false);
    }

    await page.setViewportSize({ width: 390, height: 844 });
    const box = await activeCard.boundingBox();
    expect(box).not.toBeNull();
    const cx = box!.x + box!.width / 2;
    const cy = box!.y + box!.height / 2;

    // Install long-task observer before drag to verify zero long tasks (> 50ms) during drag
    await page.evaluate(() => {
      (window as unknown as { __longTaskCount: number }).__longTaskCount = 0;
      if ('PerformanceObserver' in window) {
        const obs = new PerformanceObserver((list) => {
          (window as unknown as { __longTaskCount: number }).__longTaskCount +=
            list.getEntries().length;
        });
        try {
          obs.observe({ entryTypes: ['longtask'] });
        } catch {
          // Browser may skip longtask observation in headless profile
        }
      }
    });

    // Short drag (35px) should spring back without advancing
    await page.mouse.move(cx, cy);
    await page.mouse.down();
    await page.mouse.move(cx + 35, cy, { steps: 6 });
    await page.mouse.up();
    await expect(page.getByText('1 / 20')).toBeVisible();

    // Full swipe right (> 100px) should commit Good and advance to card 2
    await page.mouse.move(cx, cy);
    await page.mouse.down();
    await page.mouse.move(cx + 165, cy - 8, { steps: 12 });
    await page.mouse.up();
    await expect(page.getByText('2 / 20')).toBeVisible();

    // Undo restores card 1 with reversed stack counter
    await page.getByRole('button', { name: /Undo/ }).click();
    await expect(page.getByText('1 / 20')).toBeVisible();

    // Previous / Next buttons remain available and Autoplay toggle is visible on English decks too
    await expect(page.getByRole('button', { name: 'Autoplay' })).toBeVisible();
    await page.getByRole('button', { name: 'Next', exact: true }).click();
    await expect(page.getByText('2 / 20')).toBeVisible();
    await page.getByRole('button', { name: 'Previous', exact: true }).click();
    await expect(page.getByText('1 / 20')).toBeVisible();

    // Verify iPad viewport card faces prevent scroll-chaining (overflow-y: hidden & touch-action: none)
    await page.setViewportSize({ width: 820, height: 1180 });
    const faceStyles = await activeCard.evaluate((el) => {
      const innerFace = el.querySelector('.flip-card-face') as HTMLElement | null;
      return {
        cardTouchAction: getComputedStyle(el).touchAction,
        faceOverflowY: innerFace ? getComputedStyle(innerFace).overflowY : null,
      };
    });
    expect(faceStyles.cardTouchAction).toBe('none');
    expect(faceStyles.faceOverflowY).toBe('hidden');

    // Switch to Quiz mode and verify next question has clean unselected options (no stale highlight)
    await page.getByRole('tab', { name: 'Quiz' }).click();
    const firstQuizChoice = page
      .locator('button')
      .filter({ has: page.locator('kbd', { hasText: '1' }) })
      .first();
    await firstQuizChoice.click();
    await expect(page.getByText('2 / 20')).toBeVisible({ timeout: 4000 });
    const postAdvanceClasses = await page
      .locator('button')
      .filter({ has: page.locator('kbd') })
      .evaluateAll((btns) => btns.map((b) => b.className));
    for (const cls of postAdvanceClasses) {
      expect(cls).not.toContain('border-emerald-500');
      expect(cls).not.toContain('border-rose-500');
    }

    const longTasks = await page.evaluate(
      () => (window as unknown as { __longTaskCount: number }).__longTaskCount
    );
    expect(longTasks).toBe(0);
    expect(consoleErrors).toEqual([]);
  });
});
