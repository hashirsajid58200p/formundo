import { DEV_PAGES_EXTRA } from './devPagesExtra';
import { DEV_PAGES_FORMS } from './devPagesForms';
import { DEV_PAGES_SURFACES } from './devPagesSurfaces';
import type { CorpusPage } from './types';

/**
 * Smart Capture Phase B — Development / Tuning Split (75% of corpus: 42 pages, ~170+ fields).
 * Used for iterative development and rule verification in Phases C and D.
 */
export const DEV_CORPUS_PAGES: readonly CorpusPage[] = [
  ...DEV_PAGES_FORMS,
  ...DEV_PAGES_SURFACES,
  ...DEV_PAGES_EXTRA,
];
