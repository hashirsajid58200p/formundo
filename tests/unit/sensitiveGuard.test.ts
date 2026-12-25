import { describe, expect, it } from 'vitest';
import {
  checkSensitiveField,
  isSensitiveUrl,
  isSensitiveValue,
  isValidLuhn,
} from '@/core/sensitiveGuard';

describe('sensitiveGuard', () => {
  it('hard-blocks password, hidden, file, and non-text inputs', () => {
    for (const type of ['password', 'hidden', 'file', 'checkbox', 'radio', 'submit']) {
      const input = document.createElement('input');
      input.type = type;
      const result = checkSensitiveField(input);
      expect(result.blocked).toBe(true);
      expect(result.reason).toBe('blocked-input-type');
    }
  });

  it('hard-blocks autocomplete credit-card, password, and OTP hints', () => {
    const tokens = [
      'current-password',
      'new-password',
      'one-time-code',
      'cc-number',
      'cc-csc',
      'cc-exp',
      'shipping cc-name',
    ];

    for (const token of tokens) {
      const input = document.createElement('input');
      input.type = 'text';
      input.setAttribute('autocomplete', token);
      const result = checkSensitiveField(input);
      expect(result.blocked).toBe(true);
      expect(result.reason).toBe('blocked-autocomplete');
    }
  });

  it('blocks OTP, CVV, SSN, IBAN, and API-key fields via semantic labels/names', () => {
    const cases: Array<{ attrs: Record<string, string>; label?: string; expected: string }> = [
      { attrs: { name: 'otp_code' }, expected: 'otp-pattern' },
      { attrs: { placeholder: 'Enter 6-digit 2FA code' }, expected: 'otp-pattern' },
      { attrs: { name: 'cvv' }, expected: 'payment-card-pattern' },
      { attrs: { id: 'card_number' }, expected: 'payment-card-pattern' },
      { attrs: { name: 'ssn' }, expected: 'banking-identity-pattern' },
      { attrs: { id: 'iban_input' }, expected: 'banking-identity-pattern' },
      { attrs: { name: 'routing_number' }, expected: 'banking-identity-pattern' },
      { attrs: { id: 'secret-token' }, label: 'API Key', expected: 'password-pattern' },
    ];

    for (const c of cases) {
      const wrapper = document.createElement('div');
      const input = document.createElement('input');
      input.type = 'text';
      for (const [k, v] of Object.entries(c.attrs)) {
        input.setAttribute(k, v);
      }
      if (c.label) {
        const label = document.createElement('label');
        label.textContent = c.label;
        label.appendChild(input);
        wrapper.appendChild(label);
      } else {
        wrapper.appendChild(input);
      }
      document.body.appendChild(wrapper);

      const result = checkSensitiveField(input);
      expect(result.blocked).toBe(true);
      expect(result.reason).toBe(c.expected);
      wrapper.remove();
    }
  });

  it('blocks search inputs by default and allows them when excludeSearchInputs is false', () => {
    const search = document.createElement('input');
    search.type = 'search';
    expect(checkSensitiveField(search).blocked).toBe(true);
    expect(checkSensitiveField(search, { excludeSearchInputs: false }).blocked).toBe(false);

    const searchBox = document.createElement('div');
    searchBox.setAttribute('contenteditable', 'true');
    searchBox.setAttribute('role', 'searchbox');
    expect(checkSensitiveField(searchBox).blocked).toBe(true);
  });

  it('blocks explicit ignore attributes including password-manager attrs and custom user regex patterns', () => {
    for (const [attr, val] of [
      ['data-formundo-ignore', 'true'],
      ['data-sensitive', 'true'],
      ['data-private', ''],
      ['data-1p-ignore', ''],
      ['data-lpignore', 'true'],
      ['data-bwignore', 'true'],
    ] as const) {
      const ignored = document.createElement('textarea');
      ignored.setAttribute(attr, val);
      expect(checkSensitiveField(ignored).reason).toBe('explicit-ignore-attribute');
    }

    const explicitAllow = document.createElement('textarea');
    explicitAllow.setAttribute('data-lpignore', 'false');
    expect(checkSensitiveField(explicitAllow).blocked).toBe(false);

    const custom = document.createElement('textarea');
    custom.name = 'internal_medical_record';
    const res = checkSensitiveField(custom, { customFieldPatterns: ['medical_record'] });
    expect(res.blocked).toBe(true);
    expect(res.reason).toBe('custom-pattern');
  });

  it('flags auth, payment, and non-http URLs via isSensitiveUrl', () => {
    expect(isSensitiveUrl('https://accounts.google.com/signin')).toBe(true);
    expect(isSensitiveUrl('https://checkout.stripe.com/c/pay/cs_test')).toBe(true);
    expect(isSensitiveUrl('https://example.com/login')).toBe(true);
    expect(isSensitiveUrl('https://example.com/account/2fa/verify')).toBe(true);
    expect(isSensitiveUrl('https://example.com/checkout')).toBe(true);
    expect(isSensitiveUrl('chrome://settings')).toBe(true);
    expect(isSensitiveUrl('not-a-url')).toBe(true);

    expect(isSensitiveUrl('https://example.com/jobs/apply')).toBe(false);
    expect(isSensitiveUrl('http://localhost:3000/form')).toBe(false);
  });

  it('blocks sensitive values even in unlabeled textareas (Luhn CC, SSN, IBAN, secrets)', () => {
    // Standard test Visa number (passes Luhn)
    expect(isValidLuhn('4111111111111111')).toBe(true);
    expect(isSensitiveValue('4111 1111 1111 1111').reason).toBe('sensitive-value-card');
    expect(isSensitiveValue('123-45-6789').reason).toBe('sensitive-value-ssn');
    expect(isSensitiveValue('DE89 3704 0044 0532 0130 00').reason).toBe('sensitive-value-iban');
    expect(isSensitiveValue(['sk', 'live', '51H1234567890abcdef1234'].join('_')).reason).toBe('sensitive-value-secret');
    expect(isSensitiveValue('-----BEGIN RSA PRIVATE KEY-----\nMIIE...').reason).toBe(
      'sensitive-value-secret'
    );

    const plainTextarea = document.createElement('textarea');
    plainTextarea.name = 'notes';
    expect(checkSensitiveField(plainTextarea, undefined, '4111-1111-1111-1111').blocked).toBe(true);
  });

  it('allows legitimate form inputs, textareas, selects, and contenteditable editors', () => {
    const nameInput = document.createElement('input');
    nameInput.type = 'text';
    nameInput.name = 'full_name';
    nameInput.placeholder = 'Jane Doe';
    expect(checkSensitiveField(nameInput, undefined, 'Jane Doe').blocked).toBe(false);

    const coverLetter = document.createElement('textarea');
    coverLetter.name = 'cover_letter';
    expect(
      checkSensitiveField(
        coverLetter,
        undefined,
        'I am excited to apply for the Senior Systems Engineer role.'
      ).blocked
    ).toBe(false);

    const editor = document.createElement('div');
    editor.setAttribute('contenteditable', 'true');
    editor.setAttribute('aria-label', 'Post body');
    expect(checkSensitiveField(editor, undefined, 'Writing a technical deep-dive...').blocked).toBe(
      false
    );

    const select = document.createElement('select');
    select.name = 'experience_level';
    expect(checkSensitiveField(select).blocked).toBe(false);

    const combo = document.createElement('button');
    combo.type = 'button';
    combo.setAttribute('role', 'combobox');
    combo.setAttribute('aria-label', 'Work Authorization');
    expect(checkSensitiveField(combo, undefined, 'Require Sponsorship').blocked).toBe(false);
  });

  it('blocks split 6-box OTP inputs (maxlength=1), sibling code clusters, and OTP container fields without blocking DOB split fields', () => {
    // 1. Split 6-box OTP with maxlength="1" and no explicit OTP name/label
    const otpGroup = document.createElement('div');
    const otpBoxes: HTMLInputElement[] = [];
    for (let i = 0; i < 6; i += 1) {
      const box = document.createElement('input');
      box.type = 'text';
      box.setAttribute('maxlength', '1');
      box.setAttribute('inputmode', 'numeric');
      otpGroup.appendChild(box);
      otpBoxes.push(box);
    }
    document.body.appendChild(otpGroup);
    for (const box of otpBoxes) {
      const res = checkSensitiveField(box, undefined, '4');
      expect(res.blocked).toBe(true);
      expect(res.reason).toBe('otp-pattern');
    }
    otpGroup.remove();

    // 2. Sibling 4-box short numeric code cluster (maxlength="2" x 4)
    const cluster = document.createElement('div');
    const boxes: HTMLInputElement[] = [];
    for (let i = 0; i < 4; i += 1) {
      const box = document.createElement('input');
      box.type = 'text';
      box.setAttribute('maxlength', '2');
      cluster.appendChild(box);
      boxes.push(box);
    }
    document.body.appendChild(cluster);
    expect(checkSensitiveField(boxes[0]!, undefined, '12').reason).toBe('otp-pattern');
    cluster.remove();

    // 3. Unlabeled numeric input inside an OTP container heading ("Enter 6-digit verification code")
    const otpCard = document.createElement('div');
    const heading = document.createElement('p');
    heading.textContent = 'Enter the 6-digit verification code sent to your phone';
    const singleOtp = document.createElement('input');
    singleOtp.type = 'text';
    singleOtp.setAttribute('inputmode', 'numeric');
    singleOtp.setAttribute('maxlength', '6');
    singleOtp.name = 'code';
    otpCard.append(heading, singleOtp);
    document.body.appendChild(otpCard);
    expect(checkSensitiveField(singleOtp, undefined, '482910').reason).toBe('otp-pattern');
    otpCard.remove();

    // 4. Digit-box naming conventions (digit_1, otp1, verify_code)
    for (const name of ['digit_1', 'otp1', 'verify_code', 'passcode_input']) {
      const input = document.createElement('input');
      input.type = 'text';
      input.name = name;
      document.body.appendChild(input);
      expect(checkSensitiveField(input).blocked, `Expected ${name} to be blocked`).toBe(true);
      input.remove();
    }

    // 5. Split Date of Birth fields (Day maxlength=2, Month maxlength=2, Year maxlength=4) MUST NOT be blocked
    const dobWrap = document.createElement('div');
    const dobHeading = document.createElement('span');
    dobHeading.textContent = 'Date of Birth';
    const dayInput = document.createElement('input');
    dayInput.type = 'text';
    dayInput.name = 'dob_day';
    dayInput.setAttribute('maxlength', '2');
    dayInput.placeholder = 'DD';
    const monthInput = document.createElement('input');
    monthInput.type = 'text';
    monthInput.name = 'dob_month';
    monthInput.setAttribute('maxlength', '2');
    monthInput.placeholder = 'MM';
    const yearInput = document.createElement('input');
    yearInput.type = 'text';
    yearInput.name = 'dob_year';
    yearInput.setAttribute('maxlength', '4');
    yearInput.placeholder = 'YYYY';
    dobWrap.append(dobHeading, dayInput, monthInput, yearInput);
    document.body.appendChild(dobWrap);

    expect(checkSensitiveField(dayInput, undefined, '14').blocked).toBe(false);
    expect(checkSensitiveField(monthInput, undefined, '05').blocked).toBe(false);
    expect(checkSensitiveField(yearInput, undefined, '1999').blocked).toBe(false);
    dobWrap.remove();
  });
});
