import { describe, expect, it } from 'vitest';
import { DEV_CORPUS_PAGES } from './devCorpus';
import { HOLDOUT_CORPUS_PAGES } from './holdoutCorpus';
import { ALL_CORPUS_CATEGORIES, SMART_PROFILE_CATALOG } from './types';

const ALL_PAGES = [...DEV_CORPUS_PAGES, ...HOLDOUT_CORPUS_PAGES];

describe('Phase B Corpus Integrity (Structure, Split, Coverage)', () => {
  it('contains at least 40 test pages and at least 200 labelled fields', () => {
    const devFields = DEV_CORPUS_PAGES.reduce((n, p) => n + p.fields.length, 0);
    const holdoutFields = HOLDOUT_CORPUS_PAGES.reduce((n, p) => n + p.fields.length, 0);
    const totalFields = devFields + holdoutFields;

    // Report exact corpus inventory in test logs
    console.log(
      `[CORPUS_INVENTORY] pages=${ALL_PAGES.length} (dev=${DEV_CORPUS_PAGES.length}, holdout=${HOLDOUT_CORPUS_PAGES.length}, holdoutPct=${((HOLDOUT_CORPUS_PAGES.length / ALL_PAGES.length) * 100).toFixed(1)}%) | fields=${totalFields} (dev=${devFields}, holdout=${holdoutFields}, holdoutPct=${((holdoutFields / totalFields) * 100).toFixed(1)}%)`
    );

    expect(ALL_PAGES.length).toBeGreaterThanOrEqual(40);
    expect(totalFields).toBeGreaterThanOrEqual(200);
  });

  it('reserves at least 25% of pages and at least 25% of fields in the untouched holdout split', () => {
    const devFields = DEV_CORPUS_PAGES.reduce((n, p) => n + p.fields.length, 0);
    const holdoutFields = HOLDOUT_CORPUS_PAGES.reduce((n, p) => n + p.fields.length, 0);

    expect(HOLDOUT_CORPUS_PAGES.length / ALL_PAGES.length).toBeGreaterThanOrEqual(0.25);
    expect(holdoutFields / (devFields + holdoutFields)).toBeGreaterThanOrEqual(0.25);

    for (const p of DEV_CORPUS_PAGES) expect(p.split).toBe('dev');
    for (const p of HOLDOUT_CORPUS_PAGES) expect(p.split).toBe('holdout');
  });

  it('covers all 10 required page categories in both dev and holdout splits', () => {
    const devCats = new Set(DEV_CORPUS_PAGES.map((p) => p.category));
    const holdoutCats = new Set(HOLDOUT_CORPUS_PAGES.map((p) => p.category));

    for (const cat of ALL_CORPUS_CATEGORIES) {
      expect(devCats.has(cat), `dev split missing category: ${cat}`).toBe(true);
      expect(holdoutCats.has(cat), `holdout split missing category: ${cat}`).toBe(true);
    }
  });

  it('includes Pakistan-specific labels (Father Name, Mother Name, CNIC, DD/MM/YYYY) in both splits', () => {
    for (const [name, pages] of [
      ['dev', DEV_CORPUS_PAGES],
      ['holdout', HOLDOUT_CORPUS_PAGES],
    ] as const) {
      const fields = pages.flatMap((p) => p.fields);
      expect(fields.some((f) => f.expectedProfileKey === 'fatherName'), `${name}: fatherName`).toBe(
        true
      );
      expect(fields.some((f) => f.expectedProfileKey === 'motherName'), `${name}: motherName`).toBe(
        true
      );
      expect(fields.some((f) => f.tags.includes('cnic')), `${name}: CNIC`).toBe(true);
      expect(
        pages.some((p) => p.html.includes('DD/MM/YYYY')),
        `${name}: DD/MM/YYYY`
      ).toBe(true);
    }
  });

  it('covers every single key in the Gate 5 16-key profile catalog', () => {
    const presentKeys = new Set(
      ALL_PAGES.flatMap((p) => p.fields)
        .map((f) => f.expectedProfileKey)
        .filter((k): k is NonNullable<typeof k> => k !== null)
    );
    for (const key of SMART_PROFILE_CATALOG) {
      expect(presentKeys.has(key), `corpus missing catalog key: ${key}`).toBe(true);
    }
  });

  it('has unique page IDs, unique field IDs, valid URLs, and matching DOM nodes for every field', () => {
    const pageIds = new Set<string>();
    const fieldIds = new Set<string>();

    for (const page of ALL_PAGES) {
      expect(pageIds.has(page.id), `duplicate page id: ${page.id}`).toBe(false);
      pageIds.add(page.id);
      expect(() => new URL(page.url)).not.toThrow();

      document.body.innerHTML = page.html;
      for (const field of page.fields) {
        expect(fieldIds.has(field.fieldId), `duplicate field id: ${field.fieldId}`).toBe(false);
        fieldIds.add(field.fieldId);

        const el = document.querySelector(`[data-corpus-id="${field.fieldId}"]`);
        expect(el, `missing [data-corpus-id="${field.fieldId}"] in page ${page.id}`).not.toBeNull();
      }
    }
  });
});
