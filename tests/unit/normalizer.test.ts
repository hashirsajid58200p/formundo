import { describe, expect, it } from 'vitest';
import {
  formatDateForTarget,
  formatLinkForTarget,
  normalizeDateOfBirth,
  normalizeEmail,
  normalizeLink,
  normalizePhone,
  normalizeProfileValue,
} from '@/core/normalizer';

describe('normalizer', () => {
  it('normalizes messy LinkedIn URLs into canonical + path forms', () => {
    const link = normalizeLink(
      'linkedin',
      'linkedin.com/in/hashirsajid/?utm_source=share&utm_medium=member_ios'
    );
    expect(link).not.toBeNull();
    expect(link!.canonicalUrl).toBe('https://www.linkedin.com/in/hashirsajid');
    expect(link!.pathForm).toBe('in/hashirsajid');
    expect(link!.handle).toBe('hashirsajid');
  });

  it('accepts bare LinkedIn handles and in/path inputs', () => {
    expect(normalizeLink('linkedin', 'hashirsajid')!.canonicalUrl).toBe(
      'https://www.linkedin.com/in/hashirsajid'
    );
    expect(normalizeLink('linkedin', 'in/hashirsajid')!.pathForm).toBe('in/hashirsajid');
  });

  it('normalizes GitHub and X/Twitter variants', () => {
    const gh = normalizeLink('github', 'https://github.com/hashir/?ref=profile');
    expect(gh!.canonicalUrl).toBe('https://github.com/hashir');
    expect(gh!.handle).toBe('hashir');

    const tw = normalizeLink('twitter', '@hashir');
    expect(tw!.canonicalUrl).toBe('https://x.com/hashir');
    expect(tw!.handleWithAt).toBe('@hashir');
  });

  it('formats links for target field constraints', () => {
    const li = normalizeLink('linkedin', 'linkedin.com/in/hashirsajid/?utm_source=share')!;
    expect(formatLinkForTarget(li, { inputType: 'url' })).toBe(
      'https://www.linkedin.com/in/hashirsajid'
    );
    expect(formatLinkForTarget(li, { maxLength: 20, label: 'LinkedIn path' })).toBe(
      'in/hashirsajid'
    );
    expect(formatLinkForTarget(li, { placeholder: 'in/username', name: 'Linked_In' })).toBe(
      'in/hashirsajid'
    );
    expect(formatLinkForTarget(li, { placeholder: 'handle', name: 'linkedin_handle' })).toBe(
      'hashirsajid'
    );

    const tw = normalizeLink('twitter', 'https://twitter.com/hashir')!;
    expect(formatLinkForTarget(tw, { maxLength: 16, placeholder: '@handle' })).toBe('@hashir');
  });

  it('does not treat people names as website URLs', () => {
    expect(normalizeLink('fullName', 'Hashir Sajid')).toBeNull();
    expect(normalizeLink('website', 'Hashir Sajid')).toBeNull();
  });

  it('normalizes email/phone and field-aware profile values', () => {
    expect(normalizeEmail('  Hashir@Example.COM ')).toBe('hashir@example.com');
    expect(normalizePhone('+1 (415) 555-0100')).toBe('+14155550100');
    expect(normalizeProfileValue('email', 'A@B.COM')).toBe('a@b.com');
    expect(normalizeProfileValue('linkedin', 'linkedin.com/in/x/?utm_source=y')).toBe(
      'https://www.linkedin.com/in/x'
    );
    expect(normalizeProfileValue('website', 'hashir.dev/')).toBe('https://hashir.dev');
    expect(normalizeProfileValue('custom:note', '  hello   world ')).toBe('hello world');
  });

  it('falls back under maxlength constraints', () => {
    const li = normalizeLink('linkedin', 'linkedin.com/in/hashirsajid/?utm_source=share')!;
    expect(formatLinkForTarget(li, { maxLength: 20, label: 'LinkedIn Profile' })).toBe(
      'in/hashirsajid'
    );
    expect(formatLinkForTarget(li, { maxLength: 8, label: 'LinkedIn' })).toBe('hashirsa');
  });

  it('normalizes Instagram and Facebook links and adapts to URL vs username/handle fields', () => {
    const ig = normalizeLink('instagram', 'instagram.com/jordan.design/?igshid=abc123');
    expect(ig?.network).toBe('instagram');
    expect(ig?.canonicalUrl).toBe('https://www.instagram.com/jordan.design');
    expect(ig?.handle).toBe('jordan.design');
    expect(formatLinkForTarget(ig!, { inputType: 'url', label: 'Instagram URL' })).toBe(
      'https://www.instagram.com/jordan.design'
    );
    expect(formatLinkForTarget(ig!, { label: 'Instagram Username' })).toBe('jordan.design');
    expect(formatLinkForTarget(ig!, { label: 'Instagram Handle', placeholder: '@yourhandle' })).toBe(
      '@jordan.design'
    );

    const fb = normalizeLink('facebook', 'm.facebook.com/jordan.taylor/?mibextid=xyz');
    expect(fb?.network).toBe('facebook');
    expect(fb?.canonicalUrl).toBe('https://www.facebook.com/jordan.taylor');
    expect(fb?.handle).toBe('jordan.taylor');
    expect(formatLinkForTarget(fb!, { label: 'Facebook Profile URL', inputType: 'url' })).toBe(
      'https://www.facebook.com/jordan.taylor'
    );
    expect(formatLinkForTarget(fb!, { label: 'Facebook Username' })).toBe('jordan.taylor');
  });

  it('normalizes dates of birth into ISO and dynamically formats for calendar, text, and split fields', () => {
    expect(normalizeDateOfBirth('1999-05-14')).toBe('1999-05-14');
    expect(normalizeDateOfBirth('14/05/1999')).toBe('1999-05-14');
    expect(normalizeDateOfBirth('05/24/1999')).toBe('1999-05-24');
    expect(normalizeDateOfBirth('14-05-1999')).toBe('1999-05-14');
    expect(normalizeDateOfBirth('May 14, 1999')).toBe('1999-05-14');
    expect(normalizeDateOfBirth('14 May 1999')).toBe('1999-05-14');
    expect(normalizeDateOfBirth('not-a-date')).toBeNull();
    expect(normalizeProfileValue('dateOfBirth', '14/05/1999')).toBe('1999-05-14');

    // Native HTML5 calendar input always receives YYYY-MM-DD
    expect(formatDateForTarget('1999-05-14', { inputType: 'date' })).toBe('1999-05-14');
    // Text inputs adapt to placeholder/label format hints
    expect(formatDateForTarget('1999-05-14', { inputType: 'text', placeholder: 'MM/DD/YYYY' })).toBe(
      '05/14/1999'
    );
    expect(formatDateForTarget('1999-05-14', { inputType: 'text', placeholder: 'DD/MM/YYYY' })).toBe(
      '14/05/1999'
    );
    expect(formatDateForTarget('1999-05-14', { inputType: 'text', placeholder: 'DD-MM-YYYY' })).toBe(
      '14-05-1999'
    );
    expect(formatDateForTarget('1999-05-14', { inputType: 'text', placeholder: 'YYYY-MM-DD' })).toBe(
      '1999-05-14'
    );
    expect(formatDateForTarget('1999-05-14', { inputType: 'text', placeholder: 'Month DD, YYYY' })).toBe(
      'May 14, 1999'
    );
    // Split Day / Month / Year parts
    expect(formatDateForTarget('1999-05-14', { part: 'day' })).toBe('14');
    expect(formatDateForTarget('1999-05-14', { part: 'month' })).toBe('05');
    expect(formatDateForTarget('1999-05-14', { part: 'year' })).toBe('1999');

    // Gate 6 strict ambiguity: 03/04/2001 with no clue is NEVER guessed; with explicit clue it parses accurately
    expect(normalizeDateOfBirth('03/04/2001')).toBeNull();
    expect(normalizeDateOfBirth('03/04/2001', { placeholder: 'DD/MM/YYYY' })).toBe('2001-04-03');
    expect(normalizeDateOfBirth('03/04/2001', { placeholder: 'MM/DD/YYYY' })).toBe('2001-03-04');
    expect(formatDateForTarget('2001-03-04', { inputType: 'text' })).toBe('');
    expect(formatDateForTarget('2001-03-04', { inputType: 'text', placeholder: 'DD/MM/YYYY' })).toBe(
      '04/03/2001'
    );
  });

  it('rejects wrong-domain URLs in platform link fields and supports Discord handles', () => {
    expect(normalizeLink('linkedin', 'https://example.com/not-linkedin')).toBeNull();
    expect(normalizeLink('github', 'https://gitlab.com/someuser')).toBeNull();
    expect(normalizeLink('instagram', 'https://youtube.com/@notinstagram')).toBeNull();
    expect(normalizeLink('facebook', 'https://linkedin.com/in/notfacebook')).toBeNull();
    expect(normalizeLink('twitter', 'https://example.org/random')).toBeNull();

    const dc = normalizeLink('discord', 'kiran.design');
    expect(dc?.network).toBe('discord');
    expect(dc?.handle).toBe('kiran.design');
  });
});
