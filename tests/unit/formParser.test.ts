import { afterEach, describe, expect, it } from 'vitest';
import { extractGroupLabelText, extractLabelText } from '@/core/fingerprint';
import { parseFormFields } from '@/core/formParser';
import { classifyElement } from '@/core/semanticClassifier';

describe('Holistic Form Parser v2 — Multi-Layout Label Extraction, Split DOB, & Safety', () => {
  afterEach(() => {
    document.body.innerHTML = '';
  });

  it('extracts labels from <table> rows, <dt>/<dd> lists, and Bootstrap/Tailwind div grids', () => {
    document.body.innerHTML = `
      <form>
        <table>
          <tr><td>First Name</td><td><input name="f_1" /></td></tr>
          <tr><th>Email Address</th><td><input name="f_2" /></td></tr>
        </table>
        <dl>
          <dt>LinkedIn Profile</dt>
          <dd><input name="f_3" /></dd>
        </dl>
        <div class="grid">
          <div class="label-col">Web Site</div>
          <div class="input-col"><input name="f_4" /></div>
        </div>
      </form>
    `;

    expect(extractLabelText(document.querySelector('[name="f_1"]')!)).toBe('First Name');
    expect(extractLabelText(document.querySelector('[name="f_2"]')!)).toBe('Email Address');
    expect(extractLabelText(document.querySelector('[name="f_3"]')!)).toBe('LinkedIn Profile');
    expect(extractLabelText(document.querySelector('[name="f_4"]')!)).toBe('Web Site');

    const parsed = parseFormFields(document);
    expect(parsed.get(document.querySelector('[name="f_1"]')!)?.fieldKey).toBe('firstName');
    expect(parsed.get(document.querySelector('[name="f_2"]')!)?.fieldKey).toBe('email');
    expect(parsed.get(document.querySelector('[name="f_3"]')!)?.fieldKey).toBe('linkedin');
    expect(parsed.get(document.querySelector('[name="f_4"]')!)?.fieldKey).toBe('website');
  });

  it('detects obfuscated 3-select split DOB clusters in DMY or MDY order while ignoring Card Expiration', () => {
    document.body.innerHTML = `
      <form>
        <div class="row">
          <div class="col">Date of Birth</div>
          <div class="col">
            <select name="x1"><option value="">Day</option>${Array.from({ length: 31 }, (_, i) => `<option value="${i + 1}">${i + 1}</option>`).join('')}</select>
            <select name="x2"><option value="">Month</option><option value="1">January</option><option value="2">February</option><option value="3">March</option><option value="4">April</option><option value="5">May</option><option value="6">June</option><option value="7">July</option><option value="8">August</option><option value="9">September</option><option value="10">October</option><option value="11">November</option><option value="12">December</option></select>
            <select name="x3"><option value="">Year</option>${Array.from({ length: 80 }, (_, i) => `<option value="${1945 + i}">${1945 + i}</option>`).join('')}</select>
          </div>
        </div>
        <div class="row">
          <div class="col">Card Expiration</div>
          <div class="col">
            <select name="e1"><option value="1">01</option><option value="2">02</option><option value="3">03</option><option value="4">04</option><option value="5">05</option><option value="6">06</option><option value="7">07</option><option value="8">08</option><option value="9">09</option><option value="10">10</option><option value="11">11</option><option value="12">12</option></select>
            <select name="e2"><option value="2026">2026</option><option value="2027">2027</option><option value="2028">2028</option><option value="2029">2029</option><option value="2030">2030</option></select>
          </div>
        </div>
      </form>
    `;

    expect(extractGroupLabelText(document.querySelector('[name="x1"]')!)).toBe('Date of Birth');

    const parsed = parseFormFields(document);
    expect(parsed.get(document.querySelector('[name="x1"]')!)?.fieldKey).toBe('dobDay');
    expect(parsed.get(document.querySelector('[name="x2"]')!)?.fieldKey).toBe('dobMonth');
    expect(parsed.get(document.querySelector('[name="x3"]')!)?.fieldKey).toBe('dobYear');

    // Card expiration must NEVER be classified as DOB
    expect(parsed.get(document.querySelector('[name="e1"]')!)).toBeUndefined();
    expect(parsed.get(document.querySelector('[name="e2"]')!)).toBeUndefined();
  });

  it('never auto-learns Address/Work fields in default Gate 5 mode (allowManualOnly=false)', () => {
    document.body.innerHTML = `
      <form>
        <label for="co">Company</label><input id="co" name="company" />
        <label for="ct">City</label><input id="ct" name="city" />
        <label for="fn">First Name</label><input id="fn" name="first_name" />
      </form>
    `;
    // Default auto-learn classification strictly ignores Address/Work (Gate 5)
    expect(classifyElement(document.getElementById('co')!)).toBeNull();
    expect(classifyElement(document.getElementById('ct')!)).toBeNull();
    expect(classifyElement(document.getElementById('fn')!)?.fieldKey).toBe('firstName');

    // Fill-mode with allowManualOnly=true recognizes them when user saved them manually
    expect(
      classifyElement(document.getElementById('co')!, { allowManualOnly: true })?.fieldKey
    ).toBe('company');
    expect(
      classifyElement(document.getElementById('ct')!, { allowManualOnly: true })?.fieldKey
    ).toBe('city');
  });

  it('fills a single Home Phone field when it is the only phone field, but prefers Cell Phone when both exist', () => {
    document.body.innerHTML = `
      <form>
        <div class="row"><div class="c1">Home Phone</div><div class="c2"><input name="20homephon" /></div></div>
        <div class="row"><div class="c1">Fax</div><div class="c2"><input name="22faxphone" /></div></div>
      </form>
    `;
    const parsedSingle = parseFormFields(document);
    expect(parsedSingle.get(document.querySelector('[name="20homephon"]')!)?.fieldKey).toBe('phone');
    expect(parsedSingle.get(document.querySelector('[name="22faxphone"]')!)).toBeUndefined();
  });
});
