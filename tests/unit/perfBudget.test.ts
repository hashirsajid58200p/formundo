import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { FormTracker } from '@/capture/formTracker';
import { SUPPORTED_LOCALES, t } from '@/core/i18n';
import { DEFAULT_VAULT_CONFIG } from '@/core/storage';

const REPO_ROOT = process.cwd();

describe('Phase 8: Performance budget & i18n translations', () => {
  afterEach(() => {
    document.body.innerHTML = '';
    vi.restoreAllMocks();
  });

  it('keeps rapid keystroke handling well under 2ms/keystroke across 500 inputs', () => {
    const onCapture = vi.fn(async () => undefined);
    const tracker = new FormTracker({
      doc: document,
      win: window,
      config: { ...DEFAULT_VAULT_CONFIG, dataConsentAccepted: true },
      onSave: onCapture,
    });
    tracker.start();

    const textarea = document.createElement('textarea');
    textarea.id = 'cover';
    textarea.name = 'cover_letter';
    document.body.appendChild(textarea);

    const start = performance.now();
    let text = '';
    for (let i = 0; i < 500; i += 1) {
      text += i % 10 === 0 ? ' word' : 'a';
      textarea.value = text;
      textarea.dispatchEvent(new Event('input', { bubbles: true }));
    }
    const elapsedMs = performance.now() - start;
    const avgMs = elapsedMs / 500;

    tracker.destroy();

    // Debounced capture should never fire synchronously during rapid typing
    expect(onCapture).not.toHaveBeenCalled();
    expect(avgMs).toBeLessThan(2);
    expect(elapsedMs).toBeLessThan(500);
  });

  it('ships valid WebExtension _locales catalogs for all supported languages with complete keys', () => {
    expect(SUPPORTED_LOCALES).toEqual(expect.arrayContaining(['en', 'es', 'fr', 'de', 'pt_BR', 'ur']));

    const enPath = join(REPO_ROOT, 'public', '_locales', 'en', 'messages.json');
    const enCatalog = JSON.parse(readFileSync(enPath, 'utf-8')) as Record<
      string,
      { message: string }
    >;
    const requiredKeys = Object.keys(enCatalog);
    expect(requiredKeys.length).toBeGreaterThanOrEqual(20);

    for (const locale of SUPPORTED_LOCALES) {
      const p = join(REPO_ROOT, 'public', '_locales', locale, 'messages.json');
      const catalog = JSON.parse(readFileSync(p, 'utf-8')) as Record<string, { message: string }>;
      for (const key of requiredKeys) {
        expect(catalog[key]?.message?.trim().length, `Missing "${key}" in ${locale}`).toBeGreaterThan(0);
      }
    }

    // Fallback helper works cleanly outside extension runtime
    expect(t('extName', 'FormUndo')).toBe('FormUndo');
  });
});
