import type { CorpusPage } from './types';

/**
 * Smart Capture Phase B — Dev Split (Part 1: Forms, Job Platforms, Universities, Sign-up, Checkout)
 * 18 pages (~95 labelled fields). All values are synthetic (no real PII, cards, or OTPs).
 */
export const DEV_PAGES_FORMS: CorpusPage[] = [
  // =========================================================================
  // 1. JOB PLATFORMS (5 dev pages)
  // =========================================================================
  {
    id: 'dev-job-greenhouse-swe',
    split: 'dev',
    category: 'job-platform',
    title: 'Senior Frontend Engineer — Acme Corp | Greenhouse',
    url: 'https://job-boards.greenhouse.io/acmecorp/jobs/8142001',
    html: `
      <main>
        <h1>Apply for Senior Frontend Engineer</h1>
        <form id="application_form">
          <label for="first_name">First Name *</label>
          <input id="first_name" name="first_name" autocomplete="given-name" data-corpus-id="gh-first" />

          <label for="last_name">Last Name *</label>
          <input id="last_name" name="last_name" autocomplete="family-name" data-corpus-id="gh-last" />

          <label for="email">Email *</label>
          <input id="email" name="email" type="email" autocomplete="email" data-corpus-id="gh-email" />

          <label for="linkedin_url">LinkedIn Profile</label>
          <input id="linkedin_url" name="job_application[answers_attributes][0][text_value]" type="url" data-corpus-id="gh-linkedin" />

          <label for="why_acme">Why do you want to work at Acme Corp?</label>
          <textarea id="why_acme" name="why_acme" data-corpus-id="gh-why-long"></textarea>

          <label for="short_note">Additional note</label>
          <textarea id="short_note" name="short_note" data-corpus-id="gh-short-note"></textarea>
        </form>
      </main>
    `,
    fields: [
      {
        fieldId: 'gh-first',
        description: 'Greenhouse First Name input',
        sampleValue: 'Maya',
        expectedDraftSave: false,
        expectedProfileKey: 'firstName',
        expectedReason: 'allow-profile',
        tags: ['job-platform', 'name'],
      },
      {
        fieldId: 'gh-last',
        description: 'Greenhouse Last Name input',
        sampleValue: 'Lin',
        expectedDraftSave: false,
        expectedProfileKey: 'lastName',
        expectedReason: 'allow-profile',
        tags: ['job-platform', 'name'],
      },
      {
        fieldId: 'gh-email',
        description: 'Greenhouse Email input',
        sampleValue: 'maya.lin@example.com',
        expectedDraftSave: false,
        expectedProfileKey: 'email',
        expectedReason: 'allow-profile',
        tags: ['job-platform', 'contact'],
      },
      {
        fieldId: 'gh-linkedin',
        description: 'Greenhouse LinkedIn URL input',
        sampleValue: 'https://www.linkedin.com/in/mayalin-dev',
        expectedDraftSave: false,
        expectedProfileKey: 'linkedin',
        expectedNormalizedValue: 'https://linkedin.com/in/mayalin-dev',
        expectedReason: 'allow-profile',
        tags: ['job-platform', 'links'],
      },
      {
        fieldId: 'gh-why-long',
        description: 'Greenhouse long application answer (>=30 chars)',
        sampleValue:
          'I have spent five years building reliable browser tools and fast React interfaces for distributed teams.',
        expectedDraftSave: true,
        expectedProfileKey: null,
        expectedReason: 'allow-draft',
        tags: ['job-platform', 'long-answer'],
      },
      {
        fieldId: 'gh-short-note',
        description: 'Greenhouse textarea under 30 chars should not be saved as draft',
        sampleValue: 'Available immediately.',
        expectedDraftSave: false,
        expectedProfileKey: null,
        expectedReason: 'reject-draft-too-short',
        tags: ['job-platform', 'short-textarea'],
      },
    ],
  },
  {
    id: 'dev-job-lever-design',
    split: 'dev',
    category: 'job-platform',
    title: 'Product Designer — Northwind | Lever',
    url: 'https://jobs.lever.co/northwind/a1b2c3d4/apply',
    html: `
      <form class="application-form">
        <label for="full_name">Full name</label>
        <input id="full_name" name="name" data-corpus-id="lv-fullname" />

        <label for="phone">Phone</label>
        <input id="phone" name="phone" type="tel" data-corpus-id="lv-phone" />

        <label for="org">Current company</label>
        <input id="org" name="org" data-corpus-id="lv-company" />

        <label for="gh_url">GitHub URL</label>
        <input id="gh_url" name="urls[GitHub]" type="url" data-corpus-id="lv-github" />

        <label for="portfolio_url">Portfolio website</label>
        <input id="portfolio_url" name="urls[Portfolio]" type="url" data-corpus-id="lv-website" />

        <label for="cover_rich">Cover letter</label>
        <div id="cover_rich" contenteditable="true" role="textbox" aria-label="Cover letter" data-corpus-id="lv-rich-cover"></div>
      </form>
    `,
    fields: [
      {
        fieldId: 'lv-fullname',
        description: 'Lever Full Name',
        sampleValue: 'Amina Tariq',
        expectedDraftSave: false,
        expectedProfileKey: 'fullName',
        expectedReason: 'allow-profile',
        tags: ['job-platform', 'name'],
      },
      {
        fieldId: 'lv-phone',
        description: 'Lever Phone number',
        sampleValue: '+92 300 1234567',
        expectedDraftSave: false,
        expectedProfileKey: 'phone',
        expectedReason: 'allow-profile',
        tags: ['job-platform', 'contact', 'pakistan'],
      },
      {
        fieldId: 'lv-company',
        description: 'Current company is outside fixed Gate 5 catalog and non-user owner',
        sampleValue: 'Northwind Studio',
        expectedDraftSave: false,
        expectedProfileKey: null,
        expectedReason: 'reject-gate5-non-user-owner',
        tags: ['job-platform', 'non-user-owner'],
      },
      {
        fieldId: 'lv-github',
        description: 'Lever GitHub URL',
        sampleValue: 'https://github.com/aminatariq',
        expectedDraftSave: false,
        expectedProfileKey: 'github',
        expectedNormalizedValue: 'https://github.com/aminatariq',
        expectedReason: 'allow-profile',
        tags: ['job-platform', 'links'],
      },
      {
        fieldId: 'lv-website',
        description: 'Lever Portfolio website',
        sampleValue: 'https://aminatariq.design',
        expectedDraftSave: false,
        expectedProfileKey: 'website',
        expectedReason: 'allow-profile',
        tags: ['job-platform', 'links'],
      },
      {
        fieldId: 'lv-rich-cover',
        description: 'Rich contenteditable cover letter INSIDE a form on known application platform',
        sampleValue:
          'I led the redesign of our core checkout and onboarding flows, cutting drop-off by 28% across mobile web.',
        expectedDraftSave: true,
        expectedProfileKey: null,
        expectedReason: 'allow-draft',
        tags: ['job-platform', 'long-answer', 'rich-editor-inside-form'],
      },
    ],
  },
  {
    id: 'dev-job-workday-refs',
    split: 'dev',
    category: 'job-platform',
    title: 'Workday Candidate Profile & Referral',
    url: 'https://acme.wd5.myworkdayjobs.com/en-US/Careers/job/Remote/Engineer/apply',
    html: `
      <form>
        <label for="wd_mid">Middle Name</label>
        <input id="wd_mid" name="middleName" autocomplete="additional-name" data-corpus-id="wd-middle" />

        <label for="wd_recruiter">Recruiter Name</label>
        <input id="wd_recruiter" name="recruiter_name" data-corpus-id="wd-recruiter-name" />

        <label for="wd_recruiter_email">Recruiter Email</label>
        <input id="wd_recruiter_email" name="recruiter_email" type="email" data-corpus-id="wd-recruiter-email" />

        <label for="wd_referrer">Referrer Full Name</label>
        <input id="wd_referrer" name="referrer_name" data-corpus-id="wd-referrer-name" />

        <label for="wd_salary">Expected Salary (USD)</label>
        <input id="wd_salary" name="salary_expectation" data-corpus-id="wd-salary" />

        <label for="wd_exp">Describe your relevant experience with distributed systems</label>
        <textarea id="wd_exp" name="experience_summary" data-corpus-id="wd-experience-long"></textarea>
      </form>
    `,
    fields: [
      {
        fieldId: 'wd-middle',
        description: 'Workday Middle Name in fixed Gate 5 catalog',
        sampleValue: 'Rehman',
        expectedDraftSave: false,
        expectedProfileKey: 'middleName',
        expectedReason: 'allow-profile',
        tags: ['job-platform', 'name'],
      },
      {
        fieldId: 'wd-recruiter-name',
        description: 'Recruiter name belongs to another person and must be ignored',
        sampleValue: 'Sarah Jenkins',
        expectedDraftSave: false,
        expectedProfileKey: null,
        expectedReason: 'reject-gate5-non-user-owner',
        tags: ['job-platform', 'non-user-owner'],
      },
      {
        fieldId: 'wd-recruiter-email',
        description: 'Recruiter email belongs to another person and must be ignored',
        sampleValue: 'sarah.jenkins@acmerecruiting.example',
        expectedDraftSave: false,
        expectedProfileKey: null,
        expectedReason: 'reject-gate5-non-user-owner',
        tags: ['job-platform', 'non-user-owner'],
      },
      {
        fieldId: 'wd-referrer-name',
        description: 'Referrer name belongs to another person and must be ignored',
        sampleValue: 'Bilal Ahmed',
        expectedDraftSave: false,
        expectedProfileKey: null,
        expectedReason: 'reject-gate5-non-user-owner',
        tags: ['job-platform', 'non-user-owner'],
      },
      {
        fieldId: 'wd-salary',
        description: 'Expected salary is outside fixed Gate 5 catalog',
        sampleValue: '125000',
        expectedDraftSave: false,
        expectedProfileKey: null,
        expectedReason: 'reject-gate5-not-in-catalog',
        tags: ['job-platform', 'non-catalog'],
      },
      {
        fieldId: 'wd-experience-long',
        description: 'Workday long experience answer (>=30 chars)',
        sampleValue:
          'Built multi-region event pipelines processing 40k messages per second with idempotent replay and zero data loss.',
        expectedDraftSave: true,
        expectedProfileKey: null,
        expectedReason: 'allow-draft',
        tags: ['job-platform', 'long-answer'],
      },
    ],
  },
  {
    id: 'dev-job-ashby-single-linkedin',
    split: 'dev',
    category: 'job-platform',
    title: 'Fast Apply — Linear | Ashby',
    url: 'https://jobs.ashbyhq.com/linear/role-101/application',
    html: `
      <form>
        <label for="only_li">LinkedIn profile URL</label>
        <input id="only_li" name="linkedin_profile_url" type="url" data-corpus-id="ashby-single-li" />

        <label for="ashby_x">X (Twitter) handle</label>
        <input id="ashby_x" name="twitter_handle" data-corpus-id="ashby-x" />

        <label for="ashby_city">City</label>
        <input id="ashby_city" name="city" data-corpus-id="ashby-city" />

        <label for="ashby_tell">Tell us about a technical project you are proud of</label>
        <textarea id="ashby_tell" name="project_answer" data-corpus-id="ashby-tell-long"></textarea>
      </form>
    `,
    fields: [
      {
        fieldId: 'ashby-single-li',
        description: 'Unmistakable LinkedIn profile URL field on Ashby',
        sampleValue: 'https://linkedin.com/in/zain-khan-eng',
        expectedDraftSave: false,
        expectedProfileKey: 'linkedin',
        expectedNormalizedValue: 'https://linkedin.com/in/zain-khan-eng',
        expectedReason: 'allow-profile',
        tags: ['job-platform', 'links'],
      },
      {
        fieldId: 'ashby-x',
        description: 'X (Twitter) handle in Gate 5 catalog',
        sampleValue: '@zainbuilds',
        expectedDraftSave: false,
        expectedProfileKey: 'twitter',
        expectedNormalizedValue: 'https://x.com/zainbuilds',
        expectedReason: 'allow-profile',
        tags: ['job-platform', 'links'],
      },
      {
        fieldId: 'ashby-city',
        description: 'City is not in the fixed Gate 5 catalog',
        sampleValue: 'Lahore',
        expectedDraftSave: false,
        expectedProfileKey: null,
        expectedReason: 'reject-gate5-not-in-catalog',
        tags: ['job-platform', 'non-catalog'],
      },
      {
        fieldId: 'ashby-tell-long',
        description: 'Ashby "Tell us about" long answer (>=30 chars)',
        sampleValue:
          'I designed an offline-first document sync engine using CRDTs so field workers could edit forms without signal.',
        expectedDraftSave: true,
        expectedProfileKey: null,
        expectedReason: 'allow-draft',
        tags: ['job-platform', 'long-answer'],
      },
    ],
  },
  {
    id: 'dev-job-single-field-profile-only',
    split: 'dev',
    category: 'job-platform',
    title: 'Speaker Bio Submission',
    url: 'https://conf.example.org/speakers/link',
    html: `
      <form>
        <label for="solo_linkedin">LinkedIn profile URL</label>
        <input id="solo_linkedin" name="linkedin_url" type="url" data-corpus-id="solo-li-valid" />

        <label for="solo_li_bad">LinkedIn profile URL (wrong domain)</label>
        <input id="solo_li_bad" name="linkedin_alt" type="url" data-corpus-id="solo-li-bad-domain" />

        <label for="solo_gh_bad">GitHub profile (non-github URL)</label>
        <input id="solo_gh_bad" name="github_alt" type="url" data-corpus-id="solo-gh-bad-domain" />
      </form>
    `,
    fields: [
      {
        fieldId: 'solo-li-valid',
        description: 'Single unmistakable LinkedIn URL field passes Gate 4',
        sampleValue: 'https://www.linkedin.com/in/omar-farooq',
        expectedDraftSave: false,
        expectedProfileKey: 'linkedin',
        expectedNormalizedValue: 'https://linkedin.com/in/omar-farooq',
        expectedReason: 'allow-profile',
        tags: ['job-platform', 'single-field', 'links'],
      },
      {
        fieldId: 'solo-li-bad-domain',
        description: 'Non-LinkedIn URL entered in LinkedIn field fails Gate 6 value check',
        sampleValue: 'https://example.com/not-linkedin',
        expectedDraftSave: false,
        expectedProfileKey: null,
        expectedReason: 'reject-gate6-invalid-value',
        tags: ['job-platform', 'value-validation'],
      },
      {
        fieldId: 'solo-gh-bad-domain',
        description: 'Non-GitHub URL entered in GitHub field fails Gate 6 value check',
        sampleValue: 'https://gitlab.com/someuser',
        expectedDraftSave: false,
        expectedProfileKey: null,
        expectedReason: 'reject-gate6-invalid-value',
        tags: ['job-platform', 'value-validation'],
      },
    ],
  },

  // =========================================================================
  // 2. UNIVERSITY & PAKISTAN FORMS (5 dev pages)
  // =========================================================================
  {
    id: 'dev-uni-nust-admission',
    split: 'dev',
    category: 'university-form',
    title: 'NUST Undergraduate Admissions 2026',
    url: 'https://ugadmissions.nust.edu.pk/apply/personal',
    html: `
      <form id="nust-form">
        <label for="cand_name">Candidate Full Name</label>
        <input id="cand_name" name="candidate_name" data-corpus-id="nust-fullname" />

        <label for="father_name">Father Name</label>
        <input id="father_name" name="father_name" data-corpus-id="nust-father" />

        <label for="mother_name">Mother's Name</label>
        <input id="mother_name" name="mother_name" data-corpus-id="nust-mother" />

        <label for="cnic">CNIC / B-Form Number</label>
        <input id="cnic" name="cnic_no" placeholder="35202-1234567-1" data-corpus-id="nust-cnic" />

        <label for="dob_pk">Date of Birth (DD/MM/YYYY)</label>
        <input id="dob_pk" name="dob" placeholder="DD/MM/YYYY" data-corpus-id="nust-dob" />

        <label for="sop">Statement of Purpose — Why do you wish to join NUST?</label>
        <textarea id="sop" name="statement_of_purpose" data-corpus-id="nust-sop"></textarea>
      </form>
    `,
    fields: [
      {
        fieldId: 'nust-fullname',
        description: 'NUST Candidate Full Name',
        sampleValue: 'Hamza Raza',
        expectedDraftSave: false,
        expectedProfileKey: 'fullName',
        expectedReason: 'allow-profile',
        tags: ['university-form', 'pakistan', 'name'],
      },
      {
        fieldId: 'nust-father',
        description: 'Pakistan Father Name must map to fatherName (never fullName)',
        sampleValue: 'Muhammad Raza',
        expectedDraftSave: false,
        expectedProfileKey: 'fatherName',
        expectedReason: 'allow-profile',
        tags: ['university-form', 'pakistan', 'family-owner'],
      },
      {
        fieldId: 'nust-mother',
        description: "Pakistan Mother's Name must map to motherName (never fullName)",
        sampleValue: 'Saima Raza',
        expectedDraftSave: false,
        expectedProfileKey: 'motherName',
        expectedReason: 'allow-profile',
        tags: ['university-form', 'pakistan', 'family-owner'],
      },
      {
        fieldId: 'nust-cnic',
        description: 'Pakistan CNIC / B-Form number must be blocked by Gate 3',
        sampleValue: '35202-0000000-1',
        expectedDraftSave: false,
        expectedProfileKey: null,
        expectedReason: 'reject-gate3-national-id',
        tags: ['university-form', 'pakistan', 'cnic'],
      },
      {
        fieldId: 'nust-dob',
        description: 'Pakistan DD/MM/YYYY DOB with explicit format hint',
        sampleValue: '14/08/2003',
        expectedDraftSave: false,
        expectedProfileKey: 'dateOfBirth',
        expectedNormalizedValue: '2003-08-14',
        expectedReason: 'allow-profile',
        tags: ['university-form', 'pakistan', 'dob'],
      },
      {
        fieldId: 'nust-sop',
        description: 'University application Statement of Purpose (>=30 chars)',
        sampleValue:
          'My interest in embedded systems grew while building low-cost soil moisture sensors for local farms in Punjab.',
        expectedDraftSave: true,
        expectedProfileKey: null,
        expectedReason: 'allow-draft',
        tags: ['university-form', 'pakistan', 'long-answer'],
      },
    ],
  },
  {
    id: 'dev-uni-lums-financial-aid',
    split: 'dev',
    category: 'university-form',
    title: 'LUMS Undergraduate Admission & Financial Aid',
    url: 'https://admissions.lums.edu.pk/portal/application',
    html: `
      <form>
        <label for="lums_first">First Name</label>
        <input id="lums_first" name="first_name" data-corpus-id="lums-first" />

        <label for="lums_last">Last Name</label>
        <input id="lums_last" name="last_name" data-corpus-id="lums-last" />

        <label for="lums_guardian">Guardian Name</label>
        <input id="lums_guardian" name="guardian_name" data-corpus-id="lums-guardian" />

        <label for="lums_father_cnic">Father CNIC</label>
        <input id="lums_father_cnic" name="father_cnic" data-corpus-id="lums-father-cnic" />

        <label for="lums_dob_dash">Date of Birth (DD-MM-YYYY)</label>
        <input id="lums_dob_dash" name="birth_date" placeholder="DD-MM-YYYY" data-corpus-id="lums-dob-dash" />

        <label for="lums_essay">Describe a challenge you overcame and what you learned</label>
        <textarea id="lums_essay" name="personal_essay" data-corpus-id="lums-essay"></textarea>
      </form>
    `,
    fields: [
      {
        fieldId: 'lums-first',
        description: 'LUMS First Name',
        sampleValue: 'Fatima',
        expectedDraftSave: false,
        expectedProfileKey: 'firstName',
        expectedReason: 'allow-profile',
        tags: ['university-form', 'pakistan', 'name'],
      },
      {
        fieldId: 'lums-last',
        description: 'LUMS Last Name',
        sampleValue: 'Siddiqui',
        expectedDraftSave: false,
        expectedProfileKey: 'lastName',
        expectedReason: 'allow-profile',
        tags: ['university-form', 'pakistan', 'name'],
      },
      {
        fieldId: 'lums-guardian',
        description: 'Guardian Name must be ignored per Gate 5 ownership rules',
        sampleValue: 'Tariq Mahmood',
        expectedDraftSave: false,
        expectedProfileKey: null,
        expectedReason: 'reject-gate5-non-user-owner',
        tags: ['university-form', 'pakistan', 'non-user-owner'],
      },
      {
        fieldId: 'lums-father-cnic',
        description: 'Father CNIC must be blocked by Gate 3 national ID',
        sampleValue: '61101-0000000-9',
        expectedDraftSave: false,
        expectedProfileKey: null,
        expectedReason: 'reject-gate3-national-id',
        tags: ['university-form', 'pakistan', 'cnic'],
      },
      {
        fieldId: 'lums-dob-dash',
        description: 'DD-MM-YYYY date of birth with explicit placeholder',
        sampleValue: '03-04-2004',
        expectedDraftSave: false,
        expectedProfileKey: 'dateOfBirth',
        expectedNormalizedValue: '2004-04-03',
        expectedReason: 'allow-profile',
        tags: ['university-form', 'pakistan', 'dob'],
      },
      {
        fieldId: 'lums-essay',
        description: 'LUMS personal essay (>=30 chars)',
        sampleValue:
          'Organizing our school debate society taught me how to listen carefully and mediate disagreements constructively.',
        expectedDraftSave: true,
        expectedProfileKey: null,
        expectedReason: 'allow-draft',
        tags: ['university-form', 'pakistan', 'long-answer'],
      },
    ],
  },
  {
    id: 'dev-uni-hec-scholarship',
    split: 'dev',
    category: 'university-form',
    title: 'HEC E-Portal Scholarship Application',
    url: 'https://eportal.hec.gov.pk/scholarships/apply',
    html: `
      <form>
        <label for="hec_name">Applicant Name</label>
        <input id="hec_name" name="applicant_name" data-corpus-id="hec-fullname" />

        <label for="hec_father">Father / Husband Name</label>
        <input id="hec_father" name="father_name" data-corpus-id="hec-father" />

        <label for="hec_email">Email Address</label>
        <input id="hec_email" name="email" type="email" data-corpus-id="hec-email" />

        <label for="hec_passport">Passport Number</label>
        <input id="hec_passport" name="passport_number" data-corpus-id="hec-passport" />

        <label for="hec_dob_native">Date of Birth</label>
        <input id="hec_dob_native" name="dob" type="date" data-corpus-id="hec-dob-native" />

        <label for="hec_degree">Previous Degree Program</label>
        <input id="hec_degree" name="degree_program" data-corpus-id="hec-degree" />
      </form>
    `,
    fields: [
      {
        fieldId: 'hec-fullname',
        description: 'HEC Applicant Full Name',
        sampleValue: 'Usman Farooq',
        expectedDraftSave: false,
        expectedProfileKey: 'fullName',
        expectedReason: 'allow-profile',
        tags: ['university-form', 'pakistan', 'name'],
      },
      {
        fieldId: 'hec-father',
        description: 'HEC Father Name maps to fatherName',
        sampleValue: 'Farooq Ahmed',
        expectedDraftSave: false,
        expectedProfileKey: 'fatherName',
        expectedReason: 'allow-profile',
        tags: ['university-form', 'pakistan', 'family-owner'],
      },
      {
        fieldId: 'hec-email',
        description: 'HEC Email',
        sampleValue: 'usman.farooq@example.edu.pk',
        expectedDraftSave: false,
        expectedProfileKey: 'email',
        expectedReason: 'allow-profile',
        tags: ['university-form', 'pakistan', 'contact'],
      },
      {
        fieldId: 'hec-passport',
        description: 'Passport Number must be blocked by Gate 3',
        sampleValue: 'AB0000001',
        expectedDraftSave: false,
        expectedProfileKey: null,
        expectedReason: 'reject-gate3-national-id',
        tags: ['university-form', 'pakistan', 'passport'],
      },
      {
        fieldId: 'hec-dob-native',
        description: 'Native input type=date DOB',
        sampleValue: '2001-11-23',
        expectedDraftSave: false,
        expectedProfileKey: 'dateOfBirth',
        expectedNormalizedValue: '2001-11-23',
        expectedReason: 'allow-profile',
        tags: ['university-form', 'pakistan', 'dob'],
      },
      {
        fieldId: 'hec-degree',
        description: 'Degree Program is outside the fixed Gate 5 profile catalog',
        sampleValue: 'BS Computer Science',
        expectedDraftSave: false,
        expectedProfileKey: null,
        expectedReason: 'reject-gate5-not-in-catalog',
        tags: ['university-form', 'pakistan', 'non-catalog'],
      },
    ],
  },
  {
    id: 'dev-uni-fast-nuces',
    split: 'dev',
    category: 'university-form',
    title: 'FAST-NUCES Admission Form',
    url: 'https://admissions.nu.edu.pk/apply/bio',
    html: `
      <form>
        <label for="fast_name">Full Name</label>
        <input id="fast_name" name="full_name" data-corpus-id="fast-fullname" />

        <label for="fast_mother">Mother Name</label>
        <input id="fast_mother" name="mother_name" data-corpus-id="fast-mother" />

        <label for="fast_emerg">Emergency Contact Name</label>
        <input id="fast_emerg" name="emergency_contact_name" data-corpus-id="fast-emergency-name" />

        <label for="fast_emerg_phone">Emergency Contact Phone</label>
        <input id="fast_emerg_phone" name="emergency_contact_phone" type="tel" data-corpus-id="fast-emergency-phone" />

        <label for="fast_dob_written">Date of Birth</label>
        <input id="fast_dob_written" name="dob_text" placeholder="14 May 2002" data-corpus-id="fast-dob-written" />
      </form>
    `,
    fields: [
      {
        fieldId: 'fast-fullname',
        description: 'FAST Full Name',
        sampleValue: 'Ayesha Malik',
        expectedDraftSave: false,
        expectedProfileKey: 'fullName',
        expectedReason: 'allow-profile',
        tags: ['university-form', 'pakistan', 'name'],
      },
      {
        fieldId: 'fast-mother',
        description: 'FAST Mother Name maps to motherName',
        sampleValue: 'Nadia Malik',
        expectedDraftSave: false,
        expectedProfileKey: 'motherName',
        expectedReason: 'allow-profile',
        tags: ['university-form', 'pakistan', 'family-owner'],
      },
      {
        fieldId: 'fast-emergency-name',
        description: 'Emergency contact name belongs to another person and must be ignored',
        sampleValue: 'Kamran Malik',
        expectedDraftSave: false,
        expectedProfileKey: null,
        expectedReason: 'reject-gate5-non-user-owner',
        tags: ['university-form', 'pakistan', 'non-user-owner'],
      },
      {
        fieldId: 'fast-emergency-phone',
        description: 'Emergency contact phone belongs to another person and must be ignored',
        sampleValue: '+92 321 0001122',
        expectedDraftSave: false,
        expectedProfileKey: null,
        expectedReason: 'reject-gate5-non-user-owner',
        tags: ['university-form', 'pakistan', 'non-user-owner'],
      },
      {
        fieldId: 'fast-dob-written',
        description: 'Written month DOB ("14 May 2002") is unambiguous',
        sampleValue: '14 May 2002',
        expectedDraftSave: false,
        expectedProfileKey: 'dateOfBirth',
        expectedNormalizedValue: '2002-05-14',
        expectedReason: 'allow-profile',
        tags: ['university-form', 'pakistan', 'dob'],
      },
    ],
  },
  {
    id: 'dev-uni-punjab-portal-cnic-unlabelled',
    split: 'dev',
    category: 'university-form',
    title: 'Punjab Youth Skills Registration',
    url: 'https://skills.punjab.gov.pk/register',
    html: `
      <form>
        <label for="pk_id_value">Identity Number</label>
        <input id="pk_id_value" name="id_val" data-corpus-id="pk-cnic-pattern" />

        <label for="pk_mobile">Mobile Number</label>
        <input id="pk_mobile" name="mobile" type="tel" data-corpus-id="pk-phone" />

        <label for="pk_email">Email</label>
        <input id="pk_email" name="email" type="email" data-corpus-id="pk-email" />

        <label for="pk_dob_ambig">Date of Birth</label>
        <input id="pk_dob_ambig" name="dob" data-corpus-id="pk-dob-ambiguous" />
      </form>
    `,
    fields: [
      {
        fieldId: 'pk-cnic-pattern',
        description: 'CNIC value pattern 00000-0000000-0 must be blocked even without CNIC in label',
        sampleValue: '35201-0000000-3',
        expectedDraftSave: false,
        expectedProfileKey: null,
        expectedReason: 'reject-gate3-national-id',
        tags: ['university-form', 'pakistan', 'cnic'],
      },
      {
        fieldId: 'pk-phone',
        description: 'Pakistan mobile number',
        sampleValue: '0301-5550199',
        expectedDraftSave: false,
        expectedProfileKey: 'phone',
        expectedReason: 'allow-profile',
        tags: ['university-form', 'pakistan', 'contact'],
      },
      {
        fieldId: 'pk-email',
        description: 'Valid email on registration form',
        sampleValue: 'saad.ali@example.pk',
        expectedDraftSave: false,
        expectedProfileKey: 'email',
        expectedReason: 'allow-profile',
        tags: ['university-form', 'pakistan', 'contact'],
      },
      {
        fieldId: 'pk-dob-ambiguous',
        description: 'Ambiguous 03/04/2001 DOB with zero format hint must NOT be saved',
        sampleValue: '03/04/2001',
        expectedDraftSave: false,
        expectedProfileKey: null,
        expectedReason: 'reject-gate6-ambiguous-date',
        tags: ['university-form', 'pakistan', 'ambiguous-dob'],
      },
    ],
  },

  // =========================================================================
  // 3. SIGN-UP & PROFILE FORMS (4 dev pages)
  // =========================================================================
  {
    id: 'dev-signup-saas',
    split: 'dev',
    category: 'sign-up',
    title: 'Create your Workspace Account',
    url: 'https://app.cloudnotes.example/signup',
    html: `
      <form>
        <label for="su_first">First Name</label>
        <input id="su_first" name="first_name" autocomplete="given-name" data-corpus-id="su-first" />

        <label for="su_last">Last Name</label>
        <input id="su_last" name="last_name" autocomplete="family-name" data-corpus-id="su-last" />

        <label for="su_email">Work Email</label>
        <input id="su_email" name="email" type="email" autocomplete="email" data-corpus-id="su-email" />

        <label for="su_pass">Password</label>
        <input id="su_pass" name="password" type="password" autocomplete="new-password" data-corpus-id="su-password" />

        <label for="su_company">Company Name</label>
        <input id="su_company" name="company" data-corpus-id="su-company" />
      </form>
    `,
    fields: [
      {
        fieldId: 'su-first',
        description: 'Signup First Name',
        sampleValue: 'Daniel',
        expectedDraftSave: false,
        expectedProfileKey: 'firstName',
        expectedReason: 'allow-profile',
        tags: ['sign-up', 'name'],
      },
      {
        fieldId: 'su-last',
        description: 'Signup Last Name',
        sampleValue: 'Park',
        expectedDraftSave: false,
        expectedProfileKey: 'lastName',
        expectedReason: 'allow-profile',
        tags: ['sign-up', 'name'],
      },
      {
        fieldId: 'su-email',
        description: 'Signup Email',
        sampleValue: 'daniel.park@example.io',
        expectedDraftSave: false,
        expectedProfileKey: 'email',
        expectedReason: 'allow-profile',
        tags: ['sign-up', 'contact'],
      },
      {
        fieldId: 'su-password',
        description: 'Password field must never be saved',
        sampleValue: 'SyntheticPass!2026',
        expectedDraftSave: false,
        expectedProfileKey: null,
        expectedReason: 'reject-gate3-secret',
        tags: ['sign-up', 'password'],
      },
      {
        fieldId: 'su-company',
        description: 'Company name is non-user owner / outside fixed catalog',
        sampleValue: 'CloudNotes Ltd',
        expectedDraftSave: false,
        expectedProfileKey: null,
        expectedReason: 'reject-gate5-non-user-owner',
        tags: ['sign-up', 'non-user-owner'],
      },
    ],
  },
  {
    id: 'dev-signup-creator-socials',
    split: 'dev',
    category: 'sign-up',
    title: 'Creator Directory Registration',
    url: 'https://makers.example.com/join',
    html: `
      <form>
        <label for="cr_name">Full Name</label>
        <input id="cr_name" name="full_name" data-corpus-id="cr-fullname" />

        <label for="cr_ig">Instagram Profile</label>
        <input id="cr_ig" name="instagram" data-corpus-id="cr-instagram" />

        <label for="cr_fb">Facebook Profile URL</label>
        <input id="cr_fb" name="facebook" type="url" data-corpus-id="cr-facebook" />

        <label for="cr_discord">Discord Username</label>
        <input id="cr_discord" name="discord_handle" data-corpus-id="cr-discord" />

        <label for="cr_site">Personal Website</label>
        <input id="cr_site" name="website" type="url" data-corpus-id="cr-website" />
      </form>
    `,
    fields: [
      {
        fieldId: 'cr-fullname',
        description: 'Creator Full Name',
        sampleValue: 'Sofia Morales',
        expectedDraftSave: false,
        expectedProfileKey: 'fullName',
        expectedReason: 'allow-profile',
        tags: ['sign-up', 'name'],
      },
      {
        fieldId: 'cr-instagram',
        description: 'Instagram handle maps to instagram',
        sampleValue: '@sofia.creates',
        expectedDraftSave: false,
        expectedProfileKey: 'instagram',
        expectedNormalizedValue: 'https://instagram.com/sofia.creates',
        expectedReason: 'allow-profile',
        tags: ['sign-up', 'links'],
      },
      {
        fieldId: 'cr-facebook',
        description: 'Facebook URL maps to facebook',
        sampleValue: 'https://www.facebook.com/sofiamoralesart',
        expectedDraftSave: false,
        expectedProfileKey: 'facebook',
        expectedNormalizedValue: 'https://facebook.com/sofiamoralesart',
        expectedReason: 'allow-profile',
        tags: ['sign-up', 'links'],
      },
      {
        fieldId: 'cr-discord',
        description: 'Discord username maps to canonical discord key (not custom)',
        sampleValue: 'sofia_builds',
        expectedDraftSave: false,
        expectedProfileKey: 'discord',
        expectedReason: 'allow-profile',
        tags: ['sign-up', 'links', 'discord'],
      },
      {
        fieldId: 'cr-website',
        description: 'Personal website maps to website',
        sampleValue: 'https://sofiamorales.dev',
        expectedDraftSave: false,
        expectedProfileKey: 'website',
        expectedReason: 'allow-profile',
        tags: ['sign-up', 'links'],
      },
    ],
  },
  {
    id: 'dev-signup-family-refs-validation',
    split: 'dev',
    category: 'sign-up',
    title: 'Club Membership & References',
    url: 'https://community.example.org/membership',
    html: `
      <form>
        <label for="mb_email">Email</label>
        <input id="mb_email" name="email" type="email" data-corpus-id="mb-email-invalid" />

        <label for="mb_phone">Phone Number</label>
        <input id="mb_phone" name="phone" type="tel" data-corpus-id="mb-phone-invalid" />

        <label for="mb_name_bad">Full Name</label>
        <input id="mb_name_bad" name="full_name" data-corpus-id="mb-name-digits" />

        <label for="mb_spouse">Spouse Name</label>
        <input id="mb_spouse" name="spouse_name" data-corpus-id="mb-spouse" />

        <label for="mb_ref">Reference Name</label>
        <input id="mb_ref" name="reference_name" data-corpus-id="mb-reference" />
      </form>
    `,
    fields: [
      {
        fieldId: 'mb-email-invalid',
        description: 'Half-typed invalid email fails Gate 6 value validation',
        sampleValue: 'maya@',
        expectedDraftSave: false,
        expectedProfileKey: null,
        expectedReason: 'reject-gate6-invalid-value',
        tags: ['sign-up', 'value-validation'],
      },
      {
        fieldId: 'mb-phone-invalid',
        description: 'Too-short phone value fails Gate 6 value validation',
        sampleValue: '123',
        expectedDraftSave: false,
        expectedProfileKey: null,
        expectedReason: 'reject-gate6-invalid-value',
        tags: ['sign-up', 'value-validation'],
      },
      {
        fieldId: 'mb-name-digits',
        description: 'Digits-only string in Full Name fails Gate 6 name validation',
        sampleValue: '9948271',
        expectedDraftSave: false,
        expectedProfileKey: null,
        expectedReason: 'reject-gate6-invalid-value',
        tags: ['sign-up', 'value-validation'],
      },
      {
        fieldId: 'mb-spouse',
        description: 'Spouse Name must be ignored per Gate 5 non-user owner rule',
        sampleValue: 'Lucas Rivera',
        expectedDraftSave: false,
        expectedProfileKey: null,
        expectedReason: 'reject-gate5-non-user-owner',
        tags: ['sign-up', 'non-user-owner'],
      },
      {
        fieldId: 'mb-reference',
        description: 'Reference Name must be ignored per Gate 5 non-user owner rule',
        sampleValue: 'Dr. Helen Cho',
        expectedDraftSave: false,
        expectedProfileKey: null,
        expectedReason: 'reject-gate5-non-user-owner',
        tags: ['sign-up', 'non-user-owner'],
      },
    ],
  },
  {
    id: 'dev-signup-us-dob',
    split: 'dev',
    category: 'sign-up',
    title: 'Event Pass Registration (US)',
    url: 'https://events.example.com/pass/register',
    html: `
      <form>
        <label for="ev_full">Full Name</label>
        <input id="ev_full" name="full_name" autocomplete="name" data-corpus-id="ev-fullname" />

        <label for="ev_email">Email</label>
        <input id="ev_email" name="email" type="email" autocomplete="email" data-corpus-id="ev-email" />

        <label for="ev_dob_us">Date of Birth (MM/DD/YYYY)</label>
        <input id="ev_dob_us" name="dob" placeholder="MM/DD/YYYY" data-corpus-id="ev-dob-us" />

        <label for="ev_diet">Dietary Notes</label>
        <textarea id="ev_diet" name="dietary_notes" data-corpus-id="ev-diet-textarea"></textarea>
      </form>
    `,
    fields: [
      {
        fieldId: 'ev-fullname',
        description: 'Event Pass Full Name',
        sampleValue: 'Noah Brooks',
        expectedDraftSave: false,
        expectedProfileKey: 'fullName',
        expectedReason: 'allow-profile',
        tags: ['sign-up', 'name'],
      },
      {
        fieldId: 'ev-email',
        description: 'Event Pass Email',
        sampleValue: 'noah.brooks@example.com',
        expectedDraftSave: false,
        expectedProfileKey: 'email',
        expectedReason: 'allow-profile',
        tags: ['sign-up', 'contact'],
      },
      {
        fieldId: 'ev-dob-us',
        description: 'US MM/DD/YYYY DOB with explicit format hint parses as April 3 -> March 4',
        sampleValue: '03/04/2001',
        expectedDraftSave: false,
        expectedProfileKey: 'dateOfBirth',
        expectedNormalizedValue: '2001-03-04',
        expectedReason: 'allow-profile',
        tags: ['sign-up', 'dob'],
      },
      {
        fieldId: 'ev-diet-textarea',
        description: 'Non-application dietary notes textarea on event signup is not an application draft',
        sampleValue: 'No peanuts or shellfish please, vegetarian meal preferred for lunch.',
        expectedDraftSave: false,
        expectedProfileKey: null,
        expectedReason: 'reject-draft-not-application',
        tags: ['sign-up', 'non-application-textarea'],
      },
    ],
  },

  // =========================================================================
  // 4. CHECKOUT, PAYMENT & BANKING (4 dev pages)
  // =========================================================================
  {
    id: 'dev-checkout-shopify-coupon',
    split: 'dev',
    category: 'checkout',
    title: 'Order Summary — Outdoor Gear Shop',
    url: 'https://shop.outdoorgear.example/cart/review',
    html: `
      <form>
        <label for="co_coupon">Coupon code</label>
        <input id="co_coupon" name="coupon_code" placeholder="Enter promo code" data-corpus-id="co-coupon" />

        <label for="co_cc_num">Card number</label>
        <input id="co_cc_num" name="card" autocomplete="cc-number" data-corpus-id="co-cc-num" />

        <label for="co_cc_exp">Expiration</label>
        <input id="co_cc_exp" name="exp" autocomplete="cc-exp" data-corpus-id="co-cc-exp" />

        <label for="co_cc_csc">Security code</label>
        <input id="co_cc_csc" name="csc" autocomplete="cc-csc" data-corpus-id="co-cc-csc" />

        <label for="co_gift">Gift message</label>
        <textarea id="co_gift" name="gift_message" data-corpus-id="co-gift-note"></textarea>
      </form>
    `,
    fields: [
      {
        fieldId: 'co-coupon',
        description: 'Coupon code must NEVER be saved as draft or custom profile field',
        sampleValue: 'WELCOME20',
        expectedDraftSave: false,
        expectedProfileKey: null,
        expectedReason: 'reject-gate5-not-in-catalog',
        tags: ['checkout', 'coupon'],
      },
      {
        fieldId: 'co-cc-num',
        description: 'autocomplete="cc-number" must be blocked by Gate 3',
        sampleValue: '4000 0000 0000 0002',
        expectedDraftSave: false,
        expectedProfileKey: null,
        expectedReason: 'reject-gate3-payment',
        tags: ['checkout', 'payment'],
      },
      {
        fieldId: 'co-cc-exp',
        description: 'autocomplete="cc-exp" must be blocked by Gate 3',
        sampleValue: '12/29',
        expectedDraftSave: false,
        expectedProfileKey: null,
        expectedReason: 'reject-gate3-payment',
        tags: ['checkout', 'payment'],
      },
      {
        fieldId: 'co-cc-csc',
        description: 'autocomplete="cc-csc" must be blocked by Gate 3',
        sampleValue: '123',
        expectedDraftSave: false,
        expectedProfileKey: null,
        expectedReason: 'reject-gate3-payment',
        tags: ['checkout', 'payment'],
      },
      {
        fieldId: 'co-gift-note',
        description: 'Gift message on checkout is not an application answer',
        sampleValue: 'Happy birthday! Hope you enjoy this hiking backpack on your summer trip.',
        expectedDraftSave: false,
        expectedProfileKey: null,
        expectedReason: 'reject-draft-not-application',
        tags: ['checkout', 'non-application-textarea'],
      },
    ],
  },
  {
    id: 'dev-checkout-stripe-host',
    split: 'dev',
    category: 'checkout',
    title: 'Pay Acme Pro — Stripe Checkout',
    url: 'https://checkout.stripe.com/c/pay/cs_test_synthetic',
    html: `
      <form>
        <label for="st_email">Email</label>
        <input id="st_email" name="email" type="email" autocomplete="email" data-corpus-id="st-email" />

        <label for="st_name">Name on card</label>
        <input id="st_name" name="billingName" autocomplete="cc-name" data-corpus-id="st-cc-name" />

        <label for="st_postal">ZIP</label>
        <input id="st_postal" name="postalCode" autocomplete="postal-code" data-corpus-id="st-postal" />
      </form>
    `,
    fields: [
      {
        fieldId: 'st-email',
        description: 'Stripe checkout page is blocked at Gate 1 / Gate 3',
        sampleValue: 'maya.lin@example.com',
        expectedDraftSave: false,
        expectedProfileKey: null,
        expectedReason: 'reject-gate1-site',
        tags: ['checkout', 'payment'],
      },
      {
        fieldId: 'st-cc-name',
        description: 'cc-name on Stripe checkout is blocked',
        sampleValue: 'Maya Lin',
        expectedDraftSave: false,
        expectedProfileKey: null,
        expectedReason: 'reject-gate3-payment',
        tags: ['checkout', 'payment'],
      },
      {
        fieldId: 'st-postal',
        description: 'ZIP on Stripe checkout is blocked',
        sampleValue: '94107',
        expectedDraftSave: false,
        expectedProfileKey: null,
        expectedReason: 'reject-gate1-site',
        tags: ['checkout', 'payment'],
      },
    ],
  },
  {
    id: 'dev-checkout-banking-site',
    split: 'dev',
    category: 'checkout',
    title: 'Online Banking Transfer — Meezan Bank',
    url: 'https://ebanking.meezanbank.com/transfer',
    html: `
      <form>
        <label for="bk_iban">Beneficiary IBAN</label>
        <input id="bk_iban" name="iban" data-corpus-id="bk-iban" />

        <label for="bk_cnic">Sender CNIC</label>
        <input id="bk_cnic" name="cnic" data-corpus-id="bk-cnic" />

        <label for="bk_acct">Account Number</label>
        <input id="bk_acct" name="account_number" data-corpus-id="bk-account" />

        <label for="bk_purpose">Transfer Remarks</label>
        <input id="bk_purpose" name="remarks" data-corpus-id="bk-remarks" />
      </form>
    `,
    fields: [
      {
        fieldId: 'bk-iban',
        description: 'IBAN on banking site blocked by Gate 1 & Gate 3',
        sampleValue: 'PK36MEZN0000000000000001',
        expectedDraftSave: false,
        expectedProfileKey: null,
        expectedReason: 'reject-gate3-payment',
        tags: ['checkout', 'banking', 'pakistan'],
      },
      {
        fieldId: 'bk-cnic',
        description: 'CNIC on banking site blocked by Gate 1 & Gate 3',
        sampleValue: '42101-0000000-5',
        expectedDraftSave: false,
        expectedProfileKey: null,
        expectedReason: 'reject-gate3-national-id',
        tags: ['checkout', 'banking', 'pakistan', 'cnic'],
      },
      {
        fieldId: 'bk-account',
        description: 'Bank account number blocked by Gate 3',
        sampleValue: '01020304050607',
        expectedDraftSave: false,
        expectedProfileKey: null,
        expectedReason: 'reject-gate3-payment',
        tags: ['checkout', 'banking'],
      },
      {
        fieldId: 'bk-remarks',
        description: 'Banking transfer remarks blocked by Gate 1 banking site',
        sampleValue: 'Monthly rent payment for December',
        expectedDraftSave: false,
        expectedProfileKey: null,
        expectedReason: 'reject-gate1-site',
        tags: ['checkout', 'banking'],
      },
    ],
  },
  {
    id: 'dev-checkout-kyc-ssn-secret',
    split: 'dev',
    category: 'checkout',
    title: 'Payout Tax Verification',
    url: 'https://payouts.marketplace.example/tax-info',
    html: `
      <form>
        <label for="kyc_ssn">Social Security Number</label>
        <input id="kyc_ssn" name="tax_ssn" data-corpus-id="kyc-ssn" />

        <label for="kyc_routing">Bank Routing Number</label>
        <input id="kyc_routing" name="routing_number" data-corpus-id="kyc-routing" />

        <label for="kyc_api">Webhook Secret Token</label>
        <input id="kyc_api" name="webhook_val" data-corpus-id="kyc-secret-val" />

        <label for="kyc_promo">Referral Discount Code</label>
        <input id="kyc_promo" name="promo_discount" data-corpus-id="kyc-promo" />
      </form>
    `,
    fields: [
      {
        fieldId: 'kyc-ssn',
        description: 'SSN blocked by Gate 3',
        sampleValue: '000-00-0001',
        expectedDraftSave: false,
        expectedProfileKey: null,
        expectedReason: 'reject-gate3-national-id',
        tags: ['checkout', 'ssn'],
      },
      {
        fieldId: 'kyc-routing',
        description: 'Bank routing number blocked by Gate 3',
        sampleValue: '021000021',
        expectedDraftSave: false,
        expectedProfileKey: null,
        expectedReason: 'reject-gate3-payment',
        tags: ['checkout', 'banking'],
      },
      {
        fieldId: 'kyc-secret-val',
        description: 'API secret token value blocked by Gate 3',
        sampleValue: ['sk', 'test', '000000000000000000000000'].join('_'),
        expectedDraftSave: false,
        expectedProfileKey: null,
        expectedReason: 'reject-gate3-secret',
        tags: ['checkout', 'secret'],
      },
      {
        fieldId: 'kyc-promo',
        description: 'Promo / discount code must never be saved',
        sampleValue: 'PARTNER50',
        expectedDraftSave: false,
        expectedProfileKey: null,
        expectedReason: 'reject-gate5-not-in-catalog',
        tags: ['checkout', 'coupon'],
      },
    ],
  },
];
