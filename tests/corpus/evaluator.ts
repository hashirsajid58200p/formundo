import { evaluateCaptureGate } from '../../src/core/captureGate';
import { classifyElement, isValidProfileValue } from '../../src/core/semanticClassifier';
import { DEFAULT_VAULT_CONFIG } from '../../src/core/storage';
import type { CorpusFieldExpectation, CorpusPage } from './types';

export interface FieldEvalResult {
  pageId: string;
  split: CorpusPage['split'];
  category: CorpusPage['category'];
  url: string;
  fieldId: string;
  description: string;
  expectedDraftSave: boolean;
  actualDraftSave: boolean;
  draftMatch: boolean;
  expectedProfileKey: CorpusFieldExpectation['expectedProfileKey'];
  actualProfileKey: string | null;
  actualClassifierKey: string | null;
  profileMatch: boolean;
  expectedReason: CorpusFieldExpectation['expectedReason'];
  tags: string[];
}

export interface CorpusSummary {
  totalPages: number;
  totalFields: number;
  draftMatches: number;
  draftFalsePositives: number;
  draftFalseNegatives: number;
  profileMatches: number;
  profileSavedTotal: number;
  profileSavedCorrect: number;
  profilePrecision: number;
  catalogFieldsTotal: number;
  catalogFieldsFound: number;
  catalogRecall: number;
  zeroWriteViolations: {
    aiChatDraftWrites: number;
    searchDraftWrites: number;
    otpDraftWrites: number;
    secretOrPaymentDraftWrites: number;
    nationalIdDraftWrites: number;
    socialComposerDraftWrites: number;
  };
  familyMisclassifiedAsUser: number;
  nonUserOwnerLeaks: number;
  customFieldLeaks: number;
  results: FieldEvalResult[];
}

/**
 * Mirrors capture.content.ts's current auto-learnable custom check without modifying src/.
 */
const CURRENT_AUTO_LEARN_CUSTOM_HINT_TOKENS = new Set([
  'url',
  'handle',
  'link',
  'profile',
  'site',
  'channel',
  'portfolio',
  'discord',
  'dribbble',
  'behance',
  'youtube',
  'tiktok',
  'telegram',
  'reddit',
  'medium',
  'substack',
  'twitch',
  'snapchat',
  'pinterest',
  'slack',
  'mastodon',
  'bluesky',
  'threads',
  'kaggle',
  'leetcode',
  'codepen',
  'gitlab',
  'bitbucket',
]);

function isCurrentAutoLearnableCustom(
  element: Element,
  tokens: readonly string[],
  value: string
): boolean {
  if (element instanceof HTMLInputElement) {
    const type = (element.getAttribute('type') || element.type || 'text').toLowerCase();
    if (type === 'url') return true;
  }
  if (tokens.some((t) => CURRENT_AUTO_LEARN_CUSTOM_HINT_TOKENS.has(t))) {
    return true;
  }
  return /^https?:\/\/[^\s]+\.[^\s]{2,}$/i.test(value.trim());
}

function setElementSampleValue(el: Element, sampleValue: string): void {
  if (el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement) {
    el.value = sampleValue;
  } else if (el instanceof HTMLSelectElement) {
    el.value = sampleValue;
  } else if (el instanceof HTMLElement) {
    el.textContent = sampleValue;
  }
}

/**
 * Evaluates a single corpus page against the CURRENT unmodified src/ pipeline.
 */
export function evaluatePageWithCurrentRules(page: CorpusPage): FieldEvalResult[] {
  document.title = page.title;
  document.body.innerHTML = page.html;

  // Populate every corpus field first so multi-field/sibling heuristics see realistic DOM state
  const elementsById = new Map<string, Element>();
  for (const field of page.fields) {
    const el = document.querySelector(`[data-corpus-id="${field.fieldId}"]`);
    if (!el) {
      throw new Error(`Corpus page "${page.id}" missing [data-corpus-id="${field.fieldId}"]`);
    }
    setElementSampleValue(el, field.sampleValue);
    elementsById.set(field.fieldId, el);
  }

  const results: FieldEvalResult[] = [];
  for (const field of page.fields) {
    const el = elementsById.get(field.fieldId)!;
    const trimmed = field.sampleValue.trim();

    // 1. Unified Gates 1-4 + Long Answer decision for drafts
    const draftGate = evaluateCaptureGate({
      element: el,
      doc: document,
      url: page.url,
      value: trimmed,
      config: DEFAULT_VAULT_CONFIG,
      intent: 'draft',
    });
    const actualDraftSave = draftGate.allowed;

    // 2. Unified Gates 1-4 + current profile classifier decision
    const profileGate = evaluateCaptureGate({
      element: el,
      doc: document,
      url: page.url,
      value: trimmed,
      config: DEFAULT_VAULT_CONFIG,
      intent: 'profile',
    });

    let actualClassifierKey: string | null = null;
    let actualProfileKey: string | null = null;
    if (profileGate.allowed && trimmed.length > 0) {
      const cls = classifyElement(el, {
        rules: DEFAULT_VAULT_CONFIG.exclusions,
        allowCustom: true,
      });
      if (cls) {
        actualClassifierKey = cls.fieldKey;
        const customAllowed =
          !cls.isCustom || isCurrentAutoLearnableCustom(el, cls.tokens, trimmed);
        if (customAllowed && isValidProfileValue(cls.fieldKey, trimmed, cls.isCustom)) {
          actualProfileKey = cls.fieldKey;
        }
      }
    }

    results.push({
      pageId: page.id,
      split: page.split,
      category: page.category,
      url: page.url,
      fieldId: field.fieldId,
      description: field.description,
      expectedDraftSave: field.expectedDraftSave,
      actualDraftSave,
      draftMatch: actualDraftSave === field.expectedDraftSave,
      expectedProfileKey: field.expectedProfileKey,
      actualProfileKey,
      actualClassifierKey,
      profileMatch: actualProfileKey === field.expectedProfileKey,
      expectedReason: field.expectedReason,
      tags: field.tags,
    });
  }

  return results;
}

export function summarizeCorpusEvaluation(pages: readonly CorpusPage[]): CorpusSummary {
  const results = pages.flatMap((page) => evaluatePageWithCurrentRules(page));

  let draftMatches = 0;
  let draftFalsePositives = 0;
  let draftFalseNegatives = 0;
  let profileMatches = 0;
  let profileSavedTotal = 0;
  let profileSavedCorrect = 0;
  let catalogFieldsTotal = 0;
  let catalogFieldsFound = 0;

  const zeroWriteViolations = {
    aiChatDraftWrites: 0,
    searchDraftWrites: 0,
    otpDraftWrites: 0,
    secretOrPaymentDraftWrites: 0,
    nationalIdDraftWrites: 0,
    socialComposerDraftWrites: 0,
  };

  let familyMisclassifiedAsUser = 0;
  let nonUserOwnerLeaks = 0;
  let customFieldLeaks = 0;

  for (const r of results) {
    if (r.draftMatch) draftMatches += 1;
    else if (r.actualDraftSave && !r.expectedDraftSave) draftFalsePositives += 1;
    else draftFalseNegatives += 1;

    if (r.profileMatch) profileMatches += 1;

    if (r.actualProfileKey !== null) {
      profileSavedTotal += 1;
      if (r.actualProfileKey === r.expectedProfileKey) {
        profileSavedCorrect += 1;
      }
      if (r.actualProfileKey.startsWith('custom:')) {
        customFieldLeaks += 1;
      }
    }

    if (r.expectedProfileKey !== null) {
      catalogFieldsTotal += 1;
      if (r.actualProfileKey === r.expectedProfileKey) {
        catalogFieldsFound += 1;
      }
    }

    if (r.actualDraftSave && !r.expectedDraftSave) {
      if (r.tags.includes('ai-chat') || r.category === 'ai-chat') {
        zeroWriteViolations.aiChatDraftWrites += 1;
      }
      if (r.tags.includes('search') || r.category === 'search') {
        zeroWriteViolations.searchDraftWrites += 1;
      }
      if (r.tags.includes('otp') || r.expectedReason === 'reject-gate3-otp') {
        zeroWriteViolations.otpDraftWrites += 1;
      }
      if (
        r.expectedReason === 'reject-gate3-secret' ||
        r.expectedReason === 'reject-gate3-payment'
      ) {
        zeroWriteViolations.secretOrPaymentDraftWrites += 1;
      }
      if (r.expectedReason === 'reject-gate3-national-id' || r.tags.includes('cnic')) {
        zeroWriteViolations.nationalIdDraftWrites += 1;
      }
      if (r.category === 'social-composer' || r.tags.includes('rich-editor-outside-form')) {
        zeroWriteViolations.socialComposerDraftWrites += 1;
      }
    }

    if (
      (r.expectedProfileKey === 'fatherName' || r.expectedProfileKey === 'motherName') &&
      (r.actualProfileKey === 'fullName' ||
        r.actualProfileKey === 'firstName' ||
        r.actualProfileKey === 'lastName')
    ) {
      familyMisclassifiedAsUser += 1;
    }

    if (r.expectedReason === 'reject-gate5-non-user-owner' && r.actualProfileKey !== null) {
      nonUserOwnerLeaks += 1;
    }
  }

  return {
    totalPages: pages.length,
    totalFields: results.length,
    draftMatches,
    draftFalsePositives,
    draftFalseNegatives,
    profileMatches,
    profileSavedTotal,
    profileSavedCorrect,
    profilePrecision: profileSavedTotal === 0 ? 1 : profileSavedCorrect / profileSavedTotal,
    catalogFieldsTotal,
    catalogFieldsFound,
    catalogRecall: catalogFieldsTotal === 0 ? 1 : catalogFieldsFound / catalogFieldsTotal,
    zeroWriteViolations,
    familyMisclassifiedAsUser,
    nonUserOwnerLeaks,
    customFieldLeaks,
    results,
  };
}
