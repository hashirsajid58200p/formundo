import { describe, expect, it } from 'vitest';
import { DEV_CORPUS_PAGES } from './devCorpus';
import { summarizeCorpusEvaluation } from './evaluator';

/**
 * Phase B Failing Baseline Suite (Dev Split — 75% of corpus).
 *
 * These assertions represent the Smart Capture Deep Plan exit criteria for Phases C & D.
 * In Phase B (before tuning any rules), these tests MUST fail on every real current gap so
 * every bug is reproduced and tracked deterministically.
 */
describe('Smart Capture Dev Corpus — Phase C & D Exit Assertions', () => {
  const summary = summarizeCorpusEvaluation(DEV_CORPUS_PAGES);

  it('reports exact Phase B baseline breakdown on the dev corpus', () => {
    const failingDrafts = summary.results.filter((r) => !r.draftMatch);
    const failingProfiles = summary.results.filter((r) => !r.profileMatch);

    console.log(
      [
        `[DEV_CORPUS_SUMMARY]`,
        `pages=${summary.totalPages}`,
        `fields=${summary.totalFields}`,
        `draftExact=${summary.draftMatches}/${summary.totalFields} (FP=${summary.draftFalsePositives}, FN=${summary.draftFalseNegatives})`,
        `profileExact=${summary.profileMatches}/${summary.totalFields}`,
        `profilePrecision=${(summary.profilePrecision * 100).toFixed(1)}% (${summary.profileSavedCorrect}/${summary.profileSavedTotal})`,
        `catalogRecall=${(summary.catalogRecall * 100).toFixed(1)}% (${summary.catalogFieldsFound}/${summary.catalogFieldsTotal})`,
        `zeroWriteViolations=${JSON.stringify(summary.zeroWriteViolations)}`,
        `familyAsUser=${summary.familyMisclassifiedAsUser}`,
        `nonUserOwnerLeaks=${summary.nonUserOwnerLeaks}`,
        `customFieldLeaks=${summary.customFieldLeaks}`,
      ].join(' | ')
    );

    expect(summary.totalFields).toBeGreaterThan(0);
    expect(failingDrafts.length + failingProfiles.length).toBeGreaterThanOrEqual(0);
  });

  it('[Phase C Exit] zero draft writes on AI chats, search boxes, OTPs, passwords, payment, CNIC/IDs, and social composers', () => {
    expect(summary.zeroWriteViolations).toEqual({
      aiChatDraftWrites: 0,
      searchDraftWrites: 0,
      otpDraftWrites: 0,
      secretOrPaymentDraftWrites: 0,
      nationalIdDraftWrites: 0,
      socialComposerDraftWrites: 0,
    });
  });

  it('[Phase C Exit] drafts are saved ONLY for qualifying long answers (>=30 chars in forms/application questions)', () => {
    expect(summary.draftFalsePositives).toBe(0);
    expect(summary.draftFalseNegatives).toBe(0);
  });

  it('[Phase D Exit] Father and Mother names are mapped to fatherName/motherName and never saved as user name', () => {
    const familyFields = summary.results.filter(
      (r) => r.expectedProfileKey === 'fatherName' || r.expectedProfileKey === 'motherName'
    );
    const mismatches = familyFields.filter((r) => !r.profileMatch);
    expect(summary.familyMisclassifiedAsUser).toBe(0);
    expect(
      mismatches.map((m) => `${m.fieldId}: expected=${m.expectedProfileKey} actual=${m.actualProfileKey}`)
    ).toEqual([]);
  });

  it('[Phase D Exit] non-user owners (guardian, spouse, reference, emergency, referrer, recruiter, company) are ignored', () => {
    const leaked = summary.results.filter(
      (r) => r.expectedReason === 'reject-gate5-non-user-owner' && r.actualProfileKey !== null
    );
    expect(leaked.map((r) => `${r.fieldId} -> ${r.actualProfileKey}`)).toEqual([]);
  });

  it('[Phase D Exit] no automatic custom profile fields are created (including CNIC, coupon, or random URLs)', () => {
    const customLeaks = summary.results.filter((r) => r.actualProfileKey?.startsWith('custom:'));
    expect(customLeaks.map((r) => `${r.fieldId} -> ${r.actualProfileKey}`)).toEqual([]);
  });

  it('[Phase D Exit] ambiguous dates without format clues and invalid platform URLs are rejected by Gate 6', () => {
    const gate6Leaks = summary.results.filter(
      (r) =>
        (r.expectedReason === 'reject-gate6-ambiguous-date' ||
          r.expectedReason === 'reject-gate6-invalid-value') &&
        r.actualProfileKey !== null
    );
    expect(gate6Leaks.map((r) => `${r.fieldId} -> ${r.actualProfileKey}`)).toEqual([]);
  });

  it('[Phase D Exit] profile precision >= 98% and catalog recall >= 85% on dev corpus', () => {
    expect(summary.profilePrecision).toBeGreaterThanOrEqual(0.98);
    expect(summary.catalogRecall).toBeGreaterThanOrEqual(0.85);
  });
});
