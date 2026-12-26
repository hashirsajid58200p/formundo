import { describe, expect, it } from 'vitest';
import {
  buildDraftSavedReason,
  buildProfileSavedReason,
  describeWhyDraftSaved,
  describeWhyProfileSaved,
} from '@/core/whySaved';

describe('Phase F: "Why was this saved?" explanations', () => {
  it('explains why a draft was saved in plain everyday language', () => {
    document.body.innerHTML = `
      <form>
        <label for="why">Why do you want to join Acme?</label>
        <textarea id="why" name="why_acme"></textarea>
      </form>
    `;
    const textarea = document.getElementById('why')!;
    const reason = buildDraftSavedReason(
      textarea,
      'https://job-boards.greenhouse.io/acme/jobs/123',
      false
    );
    expect(reason).toContain('job-boards.greenhouse.io');
    expect(reason.toLowerCase()).toMatch(/application|long answer/);

    const fallback = describeWhyDraftSaved({
      origin: 'https://jobs.lever.co',
      reason: 'pre-wipe',
      payload: { label: 'Cover letter', name: 'cover_letter' },
    });
    expect(fallback).toContain('jobs.lever.co');
    expect(fallback.toLowerCase()).toContain('before');
  });

  it('explains why a profile item was saved (autocomplete, label match, or manual right-click)', () => {
    document.body.innerHTML = `
      <form>
        <label for="li">LinkedIn profile URL</label>
        <input id="li" name="linkedin" />
        <label for="fn">First Name</label>
        <input id="fn" autocomplete="given-name" />
      </form>
    `;

    const liReason = buildProfileSavedReason(
      document.getElementById('li')!,
      'LinkedIn',
      'https://jobs.ashbyhq.com/linear/apply',
      false
    );
    expect(liReason).toContain('LinkedIn');
    expect(liReason).toContain('jobs.ashbyhq.com');

    const acReason = buildProfileSavedReason(
      document.getElementById('fn')!,
      'First Name',
      'https://slack.com/contact-sales',
      false
    );
    expect(acReason).toContain('First Name');
    expect(acReason).toContain('slack.com');

    const manualReason = buildProfileSavedReason(
      document.getElementById('li')!,
      'LinkedIn',
      'https://example.com/form',
      true
    );
    expect(manualReason.toLowerCase()).toContain('right-click');

    const fallback = describeWhyProfileSaved({
      fieldKey: 'fatherName',
      label: "Father's Name",
      sourceOrigin: 'https://ugadmissions.nust.edu.pk',
    });
    expect(fallback).toContain("Father's Name");
    expect(fallback).toContain('ugadmissions.nust.edu.pk');
  });
});
