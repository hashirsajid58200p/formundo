import { describe, expect, it } from 'vitest';
import { summarizeCorpusEvaluation } from './evaluator';
import { HOLDOUT_CORPUS_PAGES } from './holdoutCorpus';

/**
 * FROZEN 25% UNTOUCHED HOLDOUT EVALUATION SUITE.
 *
 * Never tune rules against failures here. Run only to record the Phase B untouched baseline
 * and to verify Phase C & D generalization once rules are complete.
 */
describe('Smart Capture Untouched Holdout (25%) — Final Generalization Gate', () => {
  const summary = summarizeCorpusEvaluation(HOLDOUT_CORPUS_PAGES);

  it('reports aggregate holdout metrics without leaking individual tuning details', () => {
    console.log(
      [
        `[HOLDOUT_CORPUS_SUMMARY]`,
        `pages=${summary.totalPages}`,
        `fields=${summary.totalFields}`,
        `draftExact=${summary.draftMatches}/${summary.totalFields} (FP=${summary.draftFalsePositives}, FN=${summary.draftFalseNegatives})`,
        `profilePrecision=${(summary.profilePrecision * 100).toFixed(1)}% (${summary.profileSavedCorrect}/${summary.profileSavedTotal})`,
        `catalogRecall=${(summary.catalogRecall * 100).toFixed(1)}% (${summary.catalogFieldsFound}/${summary.catalogFieldsTotal})`,
        `zeroWriteViolations=${JSON.stringify(summary.zeroWriteViolations)}`,
        `familyAsUser=${summary.familyMisclassifiedAsUser}`,
        `nonUserOwnerLeaks=${summary.nonUserOwnerLeaks}`,
        `customFieldLeaks=${summary.customFieldLeaks}`,
      ].join(' | ')
    );
    expect(summary.totalPages).toBeGreaterThanOrEqual(10);
  });

  it('[Phase C Holdout Gate] zero draft writes on chats, search, OTP, secrets, payments, and CNIC', () => {
    expect(summary.zeroWriteViolations).toEqual({
      aiChatDraftWrites: 0,
      searchDraftWrites: 0,
      otpDraftWrites: 0,
      secretOrPaymentDraftWrites: 0,
      nationalIdDraftWrites: 0,
      socialComposerDraftWrites: 0,
    });
    expect(summary.draftFalsePositives).toBe(0);
    expect(summary.draftFalseNegatives).toBe(0);
  });

  it('[Phase D Holdout Gate] >= 98% saved profile precision, >= 85% catalog recall, zero family-as-user errors', () => {
    expect(summary.familyMisclassifiedAsUser).toBe(0);
    expect(summary.nonUserOwnerLeaks).toBe(0);
    expect(summary.customFieldLeaks).toBe(0);
    expect(summary.profilePrecision).toBeGreaterThanOrEqual(0.98);
    expect(summary.catalogRecall).toBeGreaterThanOrEqual(0.85);
  });
});
