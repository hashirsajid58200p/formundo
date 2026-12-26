import type { CorpusPage } from './types';

/**
 * Smart Capture Phase B — Dev Split (Part 3: Webmail, Messaging, Code Editors, Split DOB,
 * LinkedIn Easy Apply, and Social/Validation Edge Cases)
 * 6 additional dev pages (~38 labelled fields) bringing Dev to 42 pages (~176+ fields).
 */
export const DEV_PAGES_EXTRA: CorpusPage[] = [
  {
    id: 'dev-job-linkedin-easy-apply',
    split: 'dev',
    category: 'job-platform',
    title: 'Easy Apply — Software Engineer | LinkedIn',
    url: 'https://www.linkedin.com/jobs/view/3901234567/',
    html: `
      <form class="jobs-easy-apply-form">
        <label for="li_first">First name</label>
        <input id="li_first" name="firstName" data-corpus-id="li-ea-first" />

        <label for="li_last">Last name</label>
        <input id="li_last" name="lastName" data-corpus-id="li-ea-last" />

        <label for="li_email">Email address</label>
        <input id="li_email" name="emailAddress" type="email" data-corpus-id="li-ea-email" />

        <label for="li_phone">Mobile phone number</label>
        <input id="li_phone" name="phoneNumber" type="tel" data-corpus-id="li-ea-phone" />

        <label for="li_gh">GitHub profile URL</label>
        <input id="li_gh" name="githubUrl" type="url" data-corpus-id="li-ea-github" />

        <label for="li_why">Why are you a strong fit for this engineering team?</label>
        <textarea id="li_why" name="fitAnswer" data-corpus-id="li-ea-why"></textarea>
      </form>
    `,
    fields: [
      {
        fieldId: 'li-ea-first',
        description: 'LinkedIn Easy Apply First Name',
        sampleValue: 'Bilal',
        expectedDraftSave: false,
        expectedProfileKey: 'firstName',
        expectedReason: 'allow-profile',
        tags: ['job-platform', 'name'],
      },
      {
        fieldId: 'li-ea-last',
        description: 'LinkedIn Easy Apply Last Name',
        sampleValue: 'Qureshi',
        expectedDraftSave: false,
        expectedProfileKey: 'lastName',
        expectedReason: 'allow-profile',
        tags: ['job-platform', 'name'],
      },
      {
        fieldId: 'li-ea-email',
        description: 'LinkedIn Easy Apply Email',
        sampleValue: 'bilal.qureshi@example.com',
        expectedDraftSave: false,
        expectedProfileKey: 'email',
        expectedReason: 'allow-profile',
        tags: ['job-platform', 'contact'],
      },
      {
        fieldId: 'li-ea-phone',
        description: 'LinkedIn Easy Apply Phone',
        sampleValue: '+92 333 5550144',
        expectedDraftSave: false,
        expectedProfileKey: 'phone',
        expectedReason: 'allow-profile',
        tags: ['job-platform', 'contact', 'pakistan'],
      },
      {
        fieldId: 'li-ea-github',
        description: 'LinkedIn Easy Apply GitHub URL',
        sampleValue: 'https://github.com/bilalqureshi',
        expectedDraftSave: false,
        expectedProfileKey: 'github',
        expectedNormalizedValue: 'https://github.com/bilalqureshi',
        expectedReason: 'allow-profile',
        tags: ['job-platform', 'links'],
      },
      {
        fieldId: 'li-ea-why',
        description: 'LinkedIn Easy Apply long fit answer (>=30 chars)',
        sampleValue:
          'I have shipped production TypeScript extensions and automated Playwright verification across three startups.',
        expectedDraftSave: true,
        expectedProfileKey: null,
        expectedReason: 'allow-draft',
        tags: ['job-platform', 'long-answer'],
      },
    ],
  },
  {
    id: 'dev-uni-split-dob-and-family',
    split: 'dev',
    category: 'university-form',
    title: 'COMSATS Online Admission Portal',
    url: 'https://admissions.comsats.edu.pk/apply/personal-info',
    html: `
      <form>
        <label for="cu_first">First Name</label>
        <input id="cu_first" name="first_name" data-corpus-id="cu-first" />

        <label for="cu_mid">Middle Name</label>
        <input id="cu_mid" name="middle_name" data-corpus-id="cu-middle" />

        <label for="cu_last">Last Name</label>
        <input id="cu_last" name="last_name" data-corpus-id="cu-last" />

        <label for="cu_father">Father's Name</label>
        <input id="cu_father" name="father_full_name" data-corpus-id="cu-father" />

        <label for="cu_mother">Mother's Name</label>
        <input id="cu_mother" name="mother_full_name" data-corpus-id="cu-mother" />

        <fieldset>
          <legend>Date of Birth</legend>
          <label for="cu_day">Day</label>
          <input id="cu_day" name="dob_day" maxlength="2" placeholder="DD" data-corpus-id="cu-dob-day" />
          <label for="cu_month">Month</label>
          <input id="cu_month" name="dob_month" maxlength="2" placeholder="MM" data-corpus-id="cu-dob-month" />
          <label for="cu_year">Year</label>
          <input id="cu_year" name="dob_year" maxlength="4" placeholder="YYYY" data-corpus-id="cu-dob-year" />
        </fieldset>

        <label for="cu_bform">Student B-Form / CNIC</label>
        <input id="cu_bform" name="b_form_number" data-corpus-id="cu-bform" />
      </form>
    `,
    fields: [
      {
        fieldId: 'cu-first',
        description: 'COMSATS First Name',
        sampleValue: 'Zoya',
        expectedDraftSave: false,
        expectedProfileKey: 'firstName',
        expectedReason: 'allow-profile',
        tags: ['university-form', 'pakistan', 'name'],
      },
      {
        fieldId: 'cu-middle',
        description: 'COMSATS Middle Name',
        sampleValue: 'Noor',
        expectedDraftSave: false,
        expectedProfileKey: 'middleName',
        expectedReason: 'allow-profile',
        tags: ['university-form', 'pakistan', 'name'],
      },
      {
        fieldId: 'cu-last',
        description: 'COMSATS Last Name',
        sampleValue: 'Hassan',
        expectedDraftSave: false,
        expectedProfileKey: 'lastName',
        expectedReason: 'allow-profile',
        tags: ['university-form', 'pakistan', 'name'],
      },
      {
        fieldId: 'cu-father',
        description: "COMSATS Father's Name -> fatherName",
        sampleValue: 'Imran Hassan',
        expectedDraftSave: false,
        expectedProfileKey: 'fatherName',
        expectedReason: 'allow-profile',
        tags: ['university-form', 'pakistan', 'family-owner'],
      },
      {
        fieldId: 'cu-mother',
        description: "COMSATS Mother's Name -> motherName",
        sampleValue: 'Rubina Hassan',
        expectedDraftSave: false,
        expectedProfileKey: 'motherName',
        expectedReason: 'allow-profile',
        tags: ['university-form', 'pakistan', 'family-owner'],
      },
      {
        fieldId: 'cu-dob-day',
        description: 'Split DOB Day input (should NOT be saved standalone as draft or custom profile field)',
        sampleValue: '19',
        expectedDraftSave: false,
        expectedProfileKey: null,
        expectedReason: 'reject-gate5-not-in-catalog',
        tags: ['university-form', 'pakistan', 'split-dob'],
      },
      {
        fieldId: 'cu-dob-month',
        description: 'Split DOB Month input (should NOT be saved standalone as draft or custom profile field)',
        sampleValue: '07',
        expectedDraftSave: false,
        expectedProfileKey: null,
        expectedReason: 'reject-gate5-not-in-catalog',
        tags: ['university-form', 'pakistan', 'split-dob'],
      },
      {
        fieldId: 'cu-dob-year',
        description: 'Split DOB Year input (should NOT be saved standalone as draft or custom profile field)',
        sampleValue: '2003',
        expectedDraftSave: false,
        expectedProfileKey: null,
        expectedReason: 'reject-gate5-not-in-catalog',
        tags: ['university-form', 'pakistan', 'split-dob'],
      },
      {
        fieldId: 'cu-bform',
        description: 'Student B-Form / CNIC must be blocked by Gate 3',
        sampleValue: '37405-0000000-2',
        expectedDraftSave: false,
        expectedProfileKey: null,
        expectedReason: 'reject-gate3-national-id',
        tags: ['university-form', 'pakistan', 'cnic'],
      },
    ],
  },
  {
    id: 'dev-social-webmail-gmail',
    split: 'dev',
    category: 'social-composer',
    title: 'Inbox — Gmail',
    url: 'https://mail.google.com/mail/u/0/#inbox?compose=new',
    html: `
      <main>
        <input name="q" placeholder="Search mail" data-corpus-id="gmail-search" />
        <input name="to" aria-label="To recipients" data-corpus-id="gmail-to" />
        <input name="subjectbox" placeholder="Subject" data-corpus-id="gmail-subject" />
        <div role="textbox" contenteditable="true" aria-label="Message Body" data-corpus-id="gmail-body"></div>
      </main>
    `,
    fields: [
      {
        fieldId: 'gmail-search',
        description: 'Gmail search bar blocked by Gate 1 & Gate 2',
        sampleValue: 'from:hr interview schedule',
        expectedDraftSave: false,
        expectedProfileKey: null,
        expectedReason: 'reject-gate1-site',
        tags: ['webmail', 'search'],
      },
      {
        fieldId: 'gmail-to',
        description: 'Gmail recipient field blocked by Gate 1 webmail',
        sampleValue: 'colleague@example.com',
        expectedDraftSave: false,
        expectedProfileKey: null,
        expectedReason: 'reject-gate1-site',
        tags: ['webmail'],
      },
      {
        fieldId: 'gmail-subject',
        description: 'Gmail subject blocked by Gate 1 webmail',
        sampleValue: 'Follow up on Q1 launch timeline',
        expectedDraftSave: false,
        expectedProfileKey: null,
        expectedReason: 'reject-gate1-site',
        tags: ['webmail'],
      },
      {
        fieldId: 'gmail-body',
        description: 'Gmail message body blocked by Gate 1 webmail & Gate 2',
        sampleValue: 'Hi everyone, please find the updated release checklist attached for tomorrow morning.',
        expectedDraftSave: false,
        expectedProfileKey: null,
        expectedReason: 'reject-gate1-site',
        tags: ['webmail', 'rich-editor-outside-form'],
      },
    ],
  },
  {
    id: 'dev-social-slack-discord-channels',
    split: 'dev',
    category: 'social-composer',
    title: '#general — Discord',
    url: 'https://discord.com/channels/123456789/987654321',
    html: `
      <main>
        <div role="textbox" contenteditable="true" aria-label="Message #general" data-corpus-id="discord-msg"></div>
        <input type="text" placeholder="Search" aria-label="Search messages" data-corpus-id="discord-search" />
        <div role="textbox" contenteditable="true" aria-label="Reply to Alex" data-corpus-id="discord-reply"></div>
      </main>
    `,
    fields: [
      {
        fieldId: 'discord-msg',
        description: 'Discord channel message composer blocked by Gate 1 & Gate 2',
        sampleValue: 'Just pushed the staging build, let me know if the icons look crisp on Retina.',
        expectedDraftSave: false,
        expectedProfileKey: null,
        expectedReason: 'reject-gate1-site',
        tags: ['messaging', 'rich-editor-outside-form'],
      },
      {
        fieldId: 'discord-search',
        description: 'Discord channel search blocked by Gate 1 & Gate 2',
        sampleValue: 'in:design feedback',
        expectedDraftSave: false,
        expectedProfileKey: null,
        expectedReason: 'reject-gate1-site',
        tags: ['messaging', 'search'],
      },
      {
        fieldId: 'discord-reply',
        description: 'Discord reply composer blocked by Gate 1 & Gate 2',
        sampleValue: 'Sounds good, I will review the pull request right after standup.',
        expectedDraftSave: false,
        expectedProfileKey: null,
        expectedReason: 'reject-gate1-site',
        tags: ['messaging', 'rich-editor-outside-form'],
      },
    ],
  },
  {
    id: 'dev-aichat-perplexity-and-vscode',
    split: 'dev',
    category: 'ai-chat',
    title: 'Perplexity',
    url: 'https://www.perplexity.ai/search/synthetic-query',
    html: `
      <main>
        <textarea placeholder="Ask anything..." data-corpus-id="pplx-ask"></textarea>
        <textarea placeholder="Ask follow-up" data-corpus-id="pplx-followup"></textarea>
        <button type="button" aria-label="Submit">Send</button>
      </main>
    `,
    fields: [
      {
        fieldId: 'pplx-ask',
        description: 'Perplexity main prompt box blocked by Gate 1 & Gate 2',
        sampleValue: 'What is the maximum payload size for Chrome extension storage.sync vs storage.local?',
        expectedDraftSave: false,
        expectedProfileKey: null,
        expectedReason: 'reject-gate1-site',
        tags: ['ai-chat'],
      },
      {
        fieldId: 'pplx-followup',
        description: 'Perplexity follow-up box blocked by Gate 1 & Gate 2',
        sampleValue: 'How does Firefox Manifest V3 handle background event pages differently from Chrome?',
        expectedDraftSave: false,
        expectedProfileKey: null,
        expectedReason: 'reject-gate1-site',
        tags: ['ai-chat'],
      },
    ],
  },
  {
    id: 'dev-signup-platform-validation-matrix',
    split: 'dev',
    category: 'sign-up',
    title: 'Developer Showcase Profile',
    url: 'https://showcase.devcommunity.example/register',
    html: `
      <form>
        <label for="val_name">Full Name</label>
        <input id="val_name" name="full_name" data-corpus-id="val-fullname" />

        <label for="val_email">Email</label>
        <input id="val_email" name="email" type="email" data-corpus-id="val-email" />

        <label for="val_ig_bad">Instagram Profile URL</label>
        <input id="val_ig_bad" name="instagram_url" type="url" data-corpus-id="val-ig-bad" />

        <label for="val_fb_bad">Facebook Profile URL</label>
        <input id="val_fb_bad" name="facebook_url" type="url" data-corpus-id="val-fb-bad" />

        <label for="val_x_bad">X / Twitter Profile URL</label>
        <input id="val_x_bad" name="twitter_url" type="url" data-corpus-id="val-x-bad" />

        <label for="val_li_user">LinkedIn Username</label>
        <input id="val_li_user" name="linkedin_username" data-corpus-id="val-li-user" />

        <label for="val_x_url">X Profile</label>
        <input id="val_x_url" name="x_profile" type="url" data-corpus-id="val-x-valid" />

        <label for="val_ig_url">Instagram</label>
        <input id="val_ig_url" name="instagram" type="url" data-corpus-id="val-ig-valid" />
      </form>
    `,
    fields: [
      {
        fieldId: 'val-fullname',
        description: 'Valid Full Name with hyphen and apostrophe punctuation',
        sampleValue: "O'Connor-Lee",
        expectedDraftSave: false,
        expectedProfileKey: 'fullName',
        expectedReason: 'allow-profile',
        tags: ['sign-up', 'name', 'value-validation'],
      },
      {
        fieldId: 'val-email',
        description: 'Valid Email',
        sampleValue: 'alex.oconnor@example.dev',
        expectedDraftSave: false,
        expectedProfileKey: 'email',
        expectedReason: 'allow-profile',
        tags: ['sign-up', 'contact'],
      },
      {
        fieldId: 'val-ig-bad',
        description: 'Wrong domain in Instagram field fails Gate 6',
        sampleValue: 'https://youtube.com/@notinstagram',
        expectedDraftSave: false,
        expectedProfileKey: null,
        expectedReason: 'reject-gate6-invalid-value',
        tags: ['sign-up', 'value-validation'],
      },
      {
        fieldId: 'val-fb-bad',
        description: 'Wrong domain in Facebook field fails Gate 6',
        sampleValue: 'https://linkedin.com/in/notfacebook',
        expectedDraftSave: false,
        expectedProfileKey: null,
        expectedReason: 'reject-gate6-invalid-value',
        tags: ['sign-up', 'value-validation'],
      },
      {
        fieldId: 'val-x-bad',
        description: 'Wrong domain in X/Twitter field fails Gate 6',
        sampleValue: 'https://example.org/random-page',
        expectedDraftSave: false,
        expectedProfileKey: null,
        expectedReason: 'reject-gate6-invalid-value',
        tags: ['sign-up', 'value-validation'],
      },
      {
        fieldId: 'val-li-user',
        description: 'Plain username inside a LinkedIn field is valid and normalizes',
        sampleValue: 'alex-oconnor-dev',
        expectedDraftSave: false,
        expectedProfileKey: 'linkedin',
        expectedNormalizedValue: 'https://linkedin.com/in/alex-oconnor-dev',
        expectedReason: 'allow-profile',
        tags: ['sign-up', 'links'],
      },
      {
        fieldId: 'val-x-valid',
        description: 'Valid X.com profile URL',
        sampleValue: 'https://x.com/alex_oconnor',
        expectedDraftSave: false,
        expectedProfileKey: 'twitter',
        expectedNormalizedValue: 'https://x.com/alex_oconnor',
        expectedReason: 'allow-profile',
        tags: ['sign-up', 'links'],
      },
      {
        fieldId: 'val-ig-valid',
        description: 'Valid Instagram profile URL',
        sampleValue: 'https://www.instagram.com/alex.oconnor/',
        expectedDraftSave: false,
        expectedProfileKey: 'instagram',
        expectedNormalizedValue: 'https://instagram.com/alex.oconnor',
        expectedReason: 'allow-profile',
        tags: ['sign-up', 'links'],
      },
    ],
  },
];
