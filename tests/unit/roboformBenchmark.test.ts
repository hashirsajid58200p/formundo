import { afterEach, describe, expect, it } from 'vitest';
import { autofillFromProfile, findAutofillTargets } from '@/core/restoreEngine';
import type { ProfileFieldEntry } from '@/core/types';

function makeProfileEntry(
  fieldKey: string,
  label: string,
  value: string,
  category: ProfileFieldEntry['category'] = 'identity'
): ProfileFieldEntry {
  const now = Date.now();
  return {
    id: `entry-${fieldKey}`,
    profileId: 'default',
    fieldKey,
    label,
    category,
    isCustom: false,
    tokens: [],
    values: [{ value, updatedAt: now, useCount: 1 }],
    updatedAt: now,
  };
}

/**
 * Exact sanitized DOM structure of https://www.roboform.com/filling-test-all-fields
 * (Bootstrap .row > .col-xs-6 div-based labels, numeric-prefixed abbreviated names,
 * split Month/Day/Year <select> DOB, credit card section, and multiple phone fields).
 */
const ROBOFORM_HTML = `
<form class="container">
  <input type="hidden" name="_form_type" value="MAIN">
  <div class="row">
    <div class="col-md-5">
      <div class="row"><div class="col-xs-6 text-right">Title</div><div class="col-xs-6"><input type="text" size="20" name="01___title" value=""></div></div>
      <div class="row"><div class="col-xs-6 text-right">First Name</div><div class="col-xs-6"><input type="text" size="20" name="02frstname" value=""></div></div>
      <div class="row"><div class="col-xs-6 text-right">Middle Initial</div><div class="col-xs-6"><input type="text" size="20" name="03middle_i" value=""></div></div>
      <div class="row"><div class="col-xs-6 text-right">Last Name</div><div class="col-xs-6"><input type="text" size="20" name="04lastname" value=""></div></div>
      <div class="row"><div class="col-xs-6 text-right">Full Name</div><div class="col-xs-6"><input type="text" size="20" name="04fullname" value=""></div></div>
      <div class="row"><div class="col-xs-6 text-right">Company</div><div class="col-xs-6"><input type="text" size="20" name="05_company" value=""></div></div>
      <div class="row"><div class="col-xs-6 text-right">Position</div><div class="col-xs-6"><input type="text" size="20" name="06position" value=""></div></div>
      <div class="row"><div class="col-xs-6 text-right">Address Line 1</div><div class="col-xs-6"><input type="text" size="20" name="10address1" value=""></div></div>
      <div class="row"><div class="col-xs-6 text-right">Address Line 2</div><div class="col-xs-6"><input type="text" size="20" name="11address2" value=""></div></div>
      <div class="row"><div class="col-xs-6 text-right">City</div><div class="col-xs-6"><input type="text" size="20" name="13adr_city" value=""></div></div>
      <div class="row"><div class="col-xs-6 text-right">State / Province</div><div class="col-xs-6"><input type="text" size="20" name="14adrstate" value=""></div></div>
      <div class="row"><div class="col-xs-6 text-right">Country</div><div class="col-xs-6"><input type="text" size="20" name="15_country" value=""></div></div>
      <div class="row"><div class="col-xs-6 text-right">Zip</div><div class="col-xs-6"><input type="text" size="20" name="16addr_zip" value=""></div></div>
      <div class="row"><div class="col-xs-6 text-right">Home Phone</div><div class="col-xs-6"><input type="text" size="20" name="20homephon" value=""></div></div>
      <div class="row"><div class="col-xs-6 text-right">Work Telephone</div><div class="col-xs-6"><input type="text" size="20" name="21workphon" value=""></div></div>
      <div class="row"><div class="col-xs-6 text-right">Fax</div><div class="col-xs-6"><input type="text" size="20" name="22faxphone" value=""></div></div>
      <div class="row"><div class="col-xs-6 text-right">Cell Phone</div><div class="col-xs-6"><input type="text" size="20" name="23cellphon" value=""></div></div>
      <div class="row"><div class="col-xs-6 text-right">E-mail</div><div class="col-xs-6"><input type="text" size="20" name="24emailadr" value=""></div></div>
      <div class="row"><div class="col-xs-6 text-right">Web Site</div><div class="col-xs-6"><input type="text" size="20" name="25web_site" value=""></div></div>
    </div>
    <div class="col-md-5">
      <div class="row"><div class="col-xs-6 text-right">User ID</div><div class="col-xs-6"><input type="text" size="20" name="30_user_id" value=""></div></div>
      <div class="row"><div class="col-xs-6 text-right">Password</div><div class="col-xs-6"><input type="password" size="20" name="31password" value=""></div></div>
      <div class="row"><div class="col-xs-6 text-right">Credit Card Type</div><div class="col-xs-6"><select name="40cc__type"><option value="0" selected>(Select Card Type)</option><option value="9">Visa</option></select></div></div>
      <div class="row"><div class="col-xs-6 text-right">Credit Card Number</div><div class="col-xs-6"><input type="text" size="20" name="41ccnumber" value=""></div></div>
      <div class="row"><div class="col-xs-6 text-right">Card Verification Code</div><div class="col-xs-6"><input type="text" size="3" name="43cvc" value=""></div></div>
      <div class="row">
        <div class="col-xs-6 text-right">Card Expiration Date</div>
        <div class="col-xs-6">
          <select name="42ccexp_mm">
            <option value="1">01</option><option value="2">02</option><option value="3">03</option>
            <option value="4">04</option><option value="5">05</option><option value="6">06</option>
            <option value="7">07</option><option value="8">08</option><option value="9">09</option>
            <option value="10">10</option><option value="11">11</option><option value="12">12</option>
          </select>
          <select name="43ccexp_yy">
            <option value="2024">2024</option><option value="2025">2025</option><option value="2026">2026</option>
            <option value="2027">2027</option><option value="2028">2028</option><option value="2029">2029</option>
            <option value="2030">2030</option><option value="2031">2031</option><option value="2032">2032</option>
          </select>
        </div>
      </div>
      <div class="row"><div class="col-xs-6 text-right">Card User Name</div><div class="col-xs-6"><input type="text" size="20" name="44cc_uname" value=""></div></div>
      <div class="row"><div class="col-xs-6 text-right">Card Issuing Bank</div><div class="col-xs-6"><input type="text" size="20" name="45ccissuer" value=""></div></div>
      <div class="row"><div class="col-xs-6 text-right">Card Customer Service Phone</div><div class="col-xs-6"><input type="text" size="20" name="46cccstsvc" value=""></div></div>
      <div class="row"><div class="col-xs-6 text-right">Sex</div><div class="col-xs-6"><input type="text" size="20" name="60pers_sex" value=""></div></div>
      <div class="row"><div class="col-xs-6 text-right">Social Security Number</div><div class="col-xs-6"><input type="text" size="20" name="61pers_ssn" value=""></div></div>
      <div class="row"><div class="col-xs-6 text-right">Driver License Number</div><div class="col-xs-6"><input type="text" size="20" name="62driv_lic" value=""></div></div>
      <div class="row">
        <div class="col-xs-6 text-right">Date Of Birth</div>
        <div class="col-xs-6">
          <select name="66mm">
            <option value="0">Month</option>
            <option value="1">Jan</option><option value="2">Feb</option><option value="3">Mar</option>
            <option value="4">Apr</option><option value="5">May</option><option value="6">Jun</option>
            <option value="7">Jul</option><option value="8">Aug</option><option value="9">Sep</option>
            <option value="10">Oct</option><option value="11">Nov</option><option value="12">Dec</option>
          </select>
          <select name="67dd">
            <option value="0">Day</option>
            ${Array.from({ length: 31 }, (_, i) => `<option value="${i + 1}">${String(i + 1).padStart(2, '0')}</option>`).join('')}
          </select>
          <select name="68yy">
            <option value="0">Year</option>
            ${Array.from({ length: 111 }, (_, i) => `<option value="${1920 + i}">${1920 + i}</option>`).join('')}
          </select>
        </div>
      </div>
      <div class="row"><div class="col-xs-6 text-right">Age</div><div class="col-xs-6"><input type="text" size="20" name="66pers_age" value=""></div></div>
      <div class="row"><div class="col-xs-6 text-right">Birth Place</div><div class="col-xs-6"><input type="text" size="20" name="67birth_pl" value=""></div></div>
      <div class="row"><div class="col-xs-6 text-right">Income</div><div class="col-xs-6"><input type="text" size="20" name="68__income" value=""></div></div>
      <div class="row"><div class="col-xs-6 text-right">Custom Message</div><div class="col-xs-6"><input type="text" size="20" name="71__custom" value=""></div></div>
      <div class="row"><div class="col-xs-6 text-right">Comments</div><div class="col-xs-6"><input type="text" size="20" name="72__commnt" value=""></div></div>
    </div>
  </div>
</form>
`;

describe('RoboForm All-Fields Benchmark (Autofill Engine v2)', () => {
  afterEach(() => {
    document.body.innerHTML = '';
  });

  const val = (name: string) =>
    (document.querySelector(`[name="${name}"]`) as HTMLInputElement | HTMLSelectElement | null)
      ?.value ?? '';

  it('fills personal profile accurately on RoboForm with zero leaks into Fax, Card User Name, or Card Expiration', async () => {
    document.body.innerHTML = ROBOFORM_HTML;
    const profile: ProfileFieldEntry[] = [
      makeProfileEntry('fullName', 'Full Name', 'Hashir Sajid'),
      makeProfileEntry('fatherName', "Father's Name", 'Sajid Mushtaq'),
      makeProfileEntry('motherName', "Mother's Name", 'Shahzadi'),
      makeProfileEntry('dateOfBirth', 'Date of Birth', '2005-08-26'),
      makeProfileEntry('phone', 'Phone', '+923285993843', 'contact'),
      makeProfileEntry('email', 'Email', 'hs58200p@gmail.com', 'contact'),
      makeProfileEntry('website', 'Website / Portfolio', 'https://hashirsajid.com', 'links'),
      makeProfileEntry('github', 'GitHub', 'https://github.com/hashirsajid58200p', 'links'),
      makeProfileEntry('linkedin', 'LinkedIn', 'https://www.linkedin.com/in/hashirsajid', 'links'),
      makeProfileEntry('twitter', 'X / Twitter', 'https://x.com/hs58200p', 'links'),
    ];

    await autofillFromProfile(profile, document, { highlight: false });

    // Name fields coherent and exact
    expect(val('02frstname')).toBe('Hashir');
    expect(val('03middle_i')).toBe('');
    expect(val('04lastname')).toBe('Sajid');
    expect(val('04fullname')).toBe('Hashir Sajid');

    // Phone fills Cell Phone ONLY (never Home, Work, Fax, or Card Customer Service)
    expect(val('23cellphon')).toBe('+923285993843');
    expect(val('20homephon')).toBe('');
    expect(val('21workphon')).toBe('');
    expect(val('22faxphone')).toBe('');

    // Contact & Web Site
    expect(val('24emailadr')).toBe('hs58200p@gmail.com');
    expect(val('25web_site')).toBe('https://hashirsajid.com');

    // Split Date Of Birth <select> triplet
    expect(val('66mm')).toBe('8');
    expect(val('67dd')).toBe('26');
    expect(val('68yy')).toBe('2005');

    // Security & non-personal fields MUST stay 100% untouched
    expect(val('01___title')).toBe('');
    expect(val('30_user_id')).toBe('');
    expect(val('31password')).toBe('');
    expect(val('40cc__type')).toBe('0');
    expect(val('41ccnumber')).toBe('');
    expect(val('43cvc')).toBe('');
    expect(val('42ccexp_mm')).toBe('1');
    expect(val('43ccexp_yy')).toBe('2024');
    expect(val('44cc_uname')).toBe('');
    expect(val('45ccissuer')).toBe('');
    expect(val('46cccstsvc')).toBe('');
    expect(val('60pers_sex')).toBe('');
    expect(val('61pers_ssn')).toBe('');
    expect(val('62driv_lic')).toBe('');
    expect(val('66pers_age')).toBe('');
    expect(val('67birth_pl')).toBe('');
    expect(val('68__income')).toBe('');
    expect(val('71__custom')).toBe('');
    expect(val('72__commnt')).toBe('');
  });

  it('also fills optional manual Address & Work fields and Middle Initial when saved in Profile', async () => {
    document.body.innerHTML = ROBOFORM_HTML;
    const profile: ProfileFieldEntry[] = [
      makeProfileEntry('fullName', 'Full Name', 'Amina Tariq Khan'),
      makeProfileEntry('middleName', 'Middle Name', 'Tariq'),
      makeProfileEntry('company', 'Company', 'FormUndo Labs', 'work'),
      makeProfileEntry('jobTitle', 'Job Title', 'Software Engineer', 'work'),
      makeProfileEntry('addressLine1', 'Address Line 1', '123 Main Blvd', 'contact'),
      makeProfileEntry('addressLine2', 'Address Line 2', 'Suite 4B', 'contact'),
      makeProfileEntry('city', 'City', 'Lahore', 'contact'),
      makeProfileEntry('state', 'State / Province', 'Punjab', 'contact'),
      makeProfileEntry('country', 'Country', 'Pakistan', 'contact'),
      makeProfileEntry('postalCode', 'Postal / Zip Code', '54000', 'contact'),
    ];

    const targets = findAutofillTargets(profile, document);
    expect(targets.length).toBeGreaterThanOrEqual(10);

    await autofillFromProfile(profile, document, { highlight: false });

    expect(val('02frstname')).toBe('Amina');
    expect(val('03middle_i')).toBe('T');
    expect(val('04lastname')).toBe('Khan');
    expect(val('04fullname')).toBe('Amina Tariq Khan');
    expect(val('05_company')).toBe('FormUndo Labs');
    expect(val('06position')).toBe('Software Engineer');
    expect(val('10address1')).toBe('123 Main Blvd');
    expect(val('11address2')).toBe('Suite 4B');
    expect(val('13adr_city')).toBe('Lahore');
    expect(val('14adrstate')).toBe('Punjab');
    expect(val('15_country')).toBe('Pakistan');
    expect(val('16addr_zip')).toBe('54000');

    // Still zero leaks into sensitive fields
    expect(val('44cc_uname')).toBe('');
    expect(val('61pers_ssn')).toBe('');
  });
});
