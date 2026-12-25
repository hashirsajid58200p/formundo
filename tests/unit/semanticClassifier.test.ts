import { describe, expect, it } from 'vitest';
import {
  classifyElement,
  isValidProfileValue,
  matchSelectOptionValue,
  resolveProfileSuggestionsForElement,
  tokenizeSignal,
} from '@/core/semanticClassifier';
import type { ProfileFieldEntry } from '@/core/types';

function makeInput(attrs: Record<string, string>, labelText?: string): HTMLInputElement {
  const wrap = document.createElement('div');
  const input = document.createElement('input');
  input.type = attrs.type ?? 'text';
  for (const [k, v] of Object.entries(attrs)) {
    if (k !== 'type') input.setAttribute(k, v);
  }
  if (labelText) {
    const label = document.createElement('label');
    label.textContent = labelText;
    label.appendChild(input);
    wrap.appendChild(label);
  } else {
    wrap.appendChild(input);
  }
  document.body.appendChild(wrap);
  return input;
}

describe('semanticClassifier', () => {
  it('tokenizes camelCase, snake_case, kebab-case, and bracket paths', () => {
    expect(tokenizeSignal('first_name')).toEqual(['first', 'name']);
    expect(tokenizeSignal('applicantFirstName')).toEqual(['applicant', 'first', 'name']);
    expect(tokenizeSignal('userProfile[given-name]')).toEqual(['user', 'profile', 'given', 'name']);
    expect(tokenizeSignal('Enter your Email Address *')).toEqual(['email', 'address']);
    expect(tokenizeSignal('Linked_In')).toEqual(['linkedin']);
    expect(tokenizeSignal('linked in profile')).toEqual(['linkedin', 'profile']);
  });

  it('classifies inconsistent naming variations into canonical profile keys', () => {
    const cases: Array<{ attrs: Record<string, string>; label?: string; expected: string }> = [
      { attrs: { name: 'first_name' }, expected: 'firstName' },
      { attrs: { name: 'applicantFirstName' }, expected: 'firstName' },
      { attrs: { autocomplete: 'given-name', id: 'input-94821' }, expected: 'firstName' },
      { attrs: { name: 'user[lname]' }, expected: 'lastName' },
      { attrs: { id: 'input-88213' }, label: 'Full Name *', expected: 'fullName' },
      { attrs: { name: 'contactEmail', type: 'email' }, expected: 'email' },
      { attrs: { name: 'mobile_num', type: 'tel' }, expected: 'phone' },
      { attrs: { name: 'company_name' }, expected: 'company' },
      { attrs: { name: 'codeProfile', placeholder: 'GitHub URL' }, expected: 'github' },
      { attrs: { name: 'Linked_In', placeholder: 'in/username' }, label: 'Linked_In', expected: 'linkedin' },
      {
        attrs: {
          name: 'profile_url',
          type: 'url',
          placeholder: 'https://github.com/username',
        },
        label: 'Profile URL',
        expected: 'github',
      },
      { attrs: { name: 'x_handle', placeholder: '@handle' }, label: 'X Handle', expected: 'twitter' },
      { attrs: { name: 'nation' }, label: 'Country / Region', expected: 'country' },
    ];

    for (const c of cases) {
      const el = makeInput(c.attrs, c.label);
      const result = classifyElement(el);
      expect(result?.fieldKey, JSON.stringify(c)).toBe(c.expected);
      el.closest('div')?.remove();
    }
  });

  it('blocks sensitive fields from ever being classified into profile', () => {
    const pwd = makeInput({ type: 'password', name: 'password' });
    const cc = makeInput({ autocomplete: 'cc-number', name: 'card_number' });
    const otp = makeInput({ name: 'otp_code' });

    expect(classifyElement(pwd)).toBeNull();
    expect(classifyElement(cc)).toBeNull();
    expect(classifyElement(otp)).toBeNull();

    pwd.closest('div')?.remove();
    cc.closest('div')?.remove();
    otp.closest('div')?.remove();
  });

  it('derives fullName from firstName + lastName and splits fullName when needed', () => {
    const splitProfile: ProfileFieldEntry[] = [
      {
        fieldKey: 'firstName',
        category: 'identity',
        isCustom: false,
        label: 'First Name',
        tokens: ['first', 'name'],
        values: [{ value: 'Hashir', updatedAt: 1, useCount: 2 }],
        updatedAt: 1,
      },
      {
        fieldKey: 'lastName',
        category: 'identity',
        isCustom: false,
        label: 'Last Name',
        tokens: ['last', 'name'],
        values: [{ value: 'Sajid', updatedAt: 1, useCount: 2 }],
        updatedAt: 1,
      },
    ];

    const fullEl = makeInput({ name: 'applicantFullName' });
    const joined = resolveProfileSuggestionsForElement(fullEl, splitProfile);
    expect(joined?.suggestions[0]?.value).toBe('Hashir Sajid');
    expect(joined?.suggestions[0]?.derived).toBe(true);

    // Newer firstName + lastName takes priority over older direct fullName, keeping older as alternate
    const mixedProfile: ProfileFieldEntry[] = [
      {
        fieldKey: 'fullName',
        category: 'identity',
        isCustom: false,
        label: 'Full Name',
        tokens: ['full', 'name'],
        values: [{ value: 'Old Name', updatedAt: 1, useCount: 1 }],
        updatedAt: 1,
      },
      ...splitProfile.map((p) => ({
        ...p,
        values: p.values.map((v) => ({ ...v, updatedAt: 10 })),
        updatedAt: 10,
      })),
    ];
    const recencyJoined = resolveProfileSuggestionsForElement(fullEl, mixedProfile);
    expect(recencyJoined?.suggestions.map((s) => s.value)).toEqual(['Hashir Sajid', 'Old Name']);
    fullEl.closest('div')?.remove();

    const fullProfile: ProfileFieldEntry[] = [
      {
        fieldKey: 'fullName',
        category: 'identity',
        isCustom: false,
        label: 'Full Name',
        tokens: ['full', 'name'],
        values: [{ value: 'Amina Tariq Khan', updatedAt: 1, useCount: 1 }],
        updatedAt: 1,
      },
    ];

    const firstEl = makeInput({ name: 'fname' });
    const lastEl = makeInput({ name: 'surname' });
    expect(resolveProfileSuggestionsForElement(firstEl, fullProfile)?.suggestions[0]?.value).toBe(
      'Amina'
    );
    expect(resolveProfileSuggestionsForElement(lastEl, fullProfile)?.suggestions[0]?.value).toBe(
      'Tariq Khan'
    );
    firstEl.closest('div')?.remove();
    lastEl.closest('div')?.remove();
  });

  it('matches custom long-tail fields across synonym variations (Discord Handle <-> discord_username)', () => {
    const elA = makeInput({ name: 'discord_handle' }, 'Discord Handle');
    const clsA = classifyElement(elA);
    expect(clsA?.isCustom).toBe(true);
    expect(clsA?.fieldKey).toBe('custom:discord_handle');

    const profile: ProfileFieldEntry[] = [
      {
        fieldKey: clsA!.fieldKey,
        category: 'custom',
        isCustom: true,
        label: clsA!.label,
        tokens: clsA!.tokens,
        values: [{ value: 'hashir#4200', updatedAt: 1, useCount: 1 }],
        updatedAt: 1,
      },
    ];

    const elB = makeInput({ name: 'discord_username' });
    const matchB = resolveProfileSuggestionsForElement(elB, profile);
    expect(matchB?.suggestions[0]?.value).toBe('hashir#4200');

    elA.closest('div')?.remove();
    elB.closest('div')?.remove();
  });

  it('fuzzy-matches select options across ISO codes, labels, and prefixes', () => {
    const countrySelect = document.createElement('select');
    countrySelect.innerHTML = `
      <option value="">Choose country...</option>
      <option value="US">United States</option>
      <option value="PK">Pakistan</option>
      <option value="GB">United Kingdom</option>
    `;
    expect(matchSelectOptionValue(countrySelect, 'Pakistan')).toBe('PK');
    expect(matchSelectOptionValue(countrySelect, 'UK')).toBe('GB');
    expect(matchSelectOptionValue(countrySelect, 'USA')).toBe('US');

    const levelSelect = document.createElement('select');
    levelSelect.innerHTML = `
      <option value="">Select level</option>
      <option value="junior">Junior (0-2 years)</option>
      <option value="senior">Senior (5+ years)</option>
    `;
    expect(matchSelectOptionValue(levelSelect, 'Senior')).toBe('senior');
  });

  it('validates profile values and blocks sensitive or malformed values', () => {
    expect(isValidProfileValue('email', 'hashir@example.com')).toBe(true);
    expect(isValidProfileValue('email', 'not-an-email')).toBe(false);
    expect(isValidProfileValue('phone', '+92 300 1234567')).toBe(true);
    expect(isValidProfileValue('phone', '123')).toBe(false);
    expect(isValidProfileValue('firstName', '4111 1111 1111 1111')).toBe(false);
    expect(isValidProfileValue('custom:discord_handle', 'hashir#42', true)).toBe(true);
    expect(isValidProfileValue('bio', 'Short blurb under two hundred chars.')).toBe(true);
    expect(
      isValidProfileValue(
        'bio',
        'I have spent the last eight years building distributed systems, local-first browser extensions, encrypted storage engines, and developer tooling across TypeScript, Rust, and WebCrypto. I enjoy collaborating closely with product teams on resilient UX.'
      )
    ).toBe(false);
  });

  it('classifies Parent/Guardian Name and Date of Birth and adapts DOB across calendar, text, and split fields', () => {
    const fatherEl = makeInput({ name: 'father_name' }, "Father's Name");
    const motherEl = makeInput({ name: 'mother_name' }, "Mother's Name");
    const guardianEl = makeInput({ name: 'parent_guardian_name' }, 'Parent / Guardian Name');
    expect(classifyElement(fatherEl)?.fieldKey).toBe('parentName');
    expect(classifyElement(motherEl)?.fieldKey).toBe('parentName');
    expect(classifyElement(guardianEl)?.fieldKey).toBe('parentName');
    fatherEl.closest('div')?.remove();
    motherEl.closest('div')?.remove();
    guardianEl.closest('div')?.remove();

    const dobCalendar = makeInput({ type: 'date', name: 'dob', autocomplete: 'bday' }, 'Date of Birth');
    const dobUsText = makeInput({ type: 'text', name: 'birth_date', placeholder: 'MM/DD/YYYY' }, 'Date of Birth');
    const dobIntlText = makeInput({ type: 'text', name: 'dob_text', placeholder: 'DD/MM/YYYY' }, 'Birthday');
    const dobDayEl = makeInput({ type: 'text', name: 'dob_day', autocomplete: 'bday-day' }, 'Birth Day');
    const dobYearEl = makeInput({ type: 'text', name: 'dob_year', autocomplete: 'bday-year' }, 'Birth Year');
    const dobMonthSelect = document.createElement('select');
    dobMonthSelect.name = 'birth_month';
    dobMonthSelect.setAttribute('autocomplete', 'bday-month');
    dobMonthSelect.innerHTML = `
      <option value="">Month</option>
      <option value="4">April</option>
      <option value="5">May</option>
      <option value="6">June</option>
    `;
    document.body.appendChild(dobMonthSelect);

    expect(classifyElement(dobCalendar)?.fieldKey).toBe('dateOfBirth');
    expect(classifyElement(dobUsText)?.fieldKey).toBe('dateOfBirth');
    expect(classifyElement(dobDayEl)?.fieldKey).toBe('dobDay');
    expect(classifyElement(dobMonthSelect)?.fieldKey).toBe('dobMonth');
    expect(classifyElement(dobYearEl)?.fieldKey).toBe('dobYear');

    const profile: ProfileFieldEntry[] = [
      {
        fieldKey: 'parentName',
        category: 'identity',
        isCustom: false,
        label: 'Parent / Guardian Name',
        tokens: ['parent', 'name'],
        values: [{ value: 'David Carter', updatedAt: 1, useCount: 1 }],
        updatedAt: 1,
      },
      {
        fieldKey: 'dateOfBirth',
        category: 'identity',
        isCustom: false,
        label: 'Date of Birth',
        tokens: ['date', 'birth'],
        values: [{ value: '1999-05-14', updatedAt: 1, useCount: 1 }],
        updatedAt: 1,
      },
    ];

    expect(resolveProfileSuggestionsForElement(dobCalendar, profile)?.suggestions[0]?.value).toBe('1999-05-14');
    expect(resolveProfileSuggestionsForElement(dobUsText, profile)?.suggestions[0]?.value).toBe('05/14/1999');
    expect(resolveProfileSuggestionsForElement(dobIntlText, profile)?.suggestions[0]?.value).toBe('14/05/1999');
    expect(resolveProfileSuggestionsForElement(dobDayEl, profile)?.suggestions[0]?.value).toBe('14');
    expect(resolveProfileSuggestionsForElement(dobYearEl, profile)?.suggestions[0]?.value).toBe('1999');
    expect(resolveProfileSuggestionsForElement(dobMonthSelect, profile)?.suggestions[0]?.value).toBe('May');
    expect(matchSelectOptionValue(dobMonthSelect, '05')).toBe('5');

    dobCalendar.closest('div')?.remove();
    dobUsText.closest('div')?.remove();
    dobIntlText.closest('div')?.remove();
    dobDayEl.closest('div')?.remove();
    dobYearEl.closest('div')?.remove();
    dobMonthSelect.remove();
  });
});
