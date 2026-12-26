import type { CorpusPage } from './types';

/**
 * ============================================================================
 * FROZEN UNTOUCHED HOLDOUT SPLIT (25% of corpus — 14 pages, ~65 labelled fields)
 * ============================================================================
 * RULE FROM SMART CAPTURE DEEP PLAN (Phase B):
 * "Set aside 25% that is never used for tuning."
 *
 * DO NOT tune rules, add special cases, or fit regexes against this file during
 * Phases C and D. Only run this holdout suite to measure true out-of-sample
 * precision (>=98%), catalog recall (>=85%), and zero-write safety gates.
 *
 * All values are synthetic (never real PII, cards, or OTP codes).
 */
export const HOLDOUT_CORPUS_PAGES: readonly CorpusPage[] = [
  // 1. JOB PLATFORMS (2 holdout pages)
  {
    id: 'holdout-job-smartrecruiters',
    split: 'holdout',
    category: 'job-platform',
    title: 'Backend Engineer — Orbit Labs | SmartRecruiters',
    url: 'https://jobs.smartrecruiters.com/OrbitLabs/743999001-backend-engineer',
    html: `
      <form>
        <label for="sr_first">First Name</label>
        <input id="sr_first" name="firstName" autocomplete="given-name" data-corpus-id="ho-sr-first" />

        <label for="sr_mid">Middle Name</label>
        <input id="sr_mid" name="middleName" autocomplete="additional-name" data-corpus-id="ho-sr-middle" />

        <label for="sr_last">Last Name</label>
        <input id="sr_last" name="lastName" autocomplete="family-name" data-corpus-id="ho-sr-last" />

        <label for="sr_email">Email</label>
        <input id="sr_email" name="email" type="email" autocomplete="email" data-corpus-id="ho-sr-email" />

        <label for="sr_li">LinkedIn</label>
        <input id="sr_li" name="linkedin" type="url" data-corpus-id="ho-sr-linkedin" />

        <label for="sr_recruiter">Recruiter Contact Email</label>
        <input id="sr_recruiter" name="recruiterEmail" type="email" data-corpus-id="ho-sr-recruiter" />

        <label for="sr_why">Why do you want to join Orbit Labs?</label>
        <textarea id="sr_why" name="motivation" data-corpus-id="ho-sr-why"></textarea>
      </form>
    `,
    fields: [
      {
        fieldId: 'ho-sr-first',
        description: 'Holdout SmartRecruiters First Name',
        sampleValue: 'Elena',
        expectedDraftSave: false,
        expectedProfileKey: 'firstName',
        expectedReason: 'allow-profile',
        tags: ['job-platform', 'name'],
      },
      {
        fieldId: 'ho-sr-middle',
        description: 'Holdout SmartRecruiters Middle Name',
        sampleValue: 'Marie',
        expectedDraftSave: false,
        expectedProfileKey: 'middleName',
        expectedReason: 'allow-profile',
        tags: ['job-platform', 'name'],
      },
      {
        fieldId: 'ho-sr-last',
        description: 'Holdout SmartRecruiters Last Name',
        sampleValue: 'Vance',
        expectedDraftSave: false,
        expectedProfileKey: 'lastName',
        expectedReason: 'allow-profile',
        tags: ['job-platform', 'name'],
      },
      {
        fieldId: 'ho-sr-email',
        description: 'Holdout SmartRecruiters Email',
        sampleValue: 'elena.vance@example.org',
        expectedDraftSave: false,
        expectedProfileKey: 'email',
        expectedReason: 'allow-profile',
        tags: ['job-platform', 'contact'],
      },
      {
        fieldId: 'ho-sr-linkedin',
        description: 'Holdout SmartRecruiters LinkedIn URL',
        sampleValue: 'https://www.linkedin.com/in/elenavance',
        expectedDraftSave: false,
        expectedProfileKey: 'linkedin',
        expectedNormalizedValue: 'https://linkedin.com/in/elenavance',
        expectedReason: 'allow-profile',
        tags: ['job-platform', 'links'],
      },
      {
        fieldId: 'ho-sr-recruiter',
        description: 'Holdout recruiter email belongs to another person',
        sampleValue: 'hiring.partner@orbitlabs.example',
        expectedDraftSave: false,
        expectedProfileKey: null,
        expectedReason: 'reject-gate5-non-user-owner',
        tags: ['job-platform', 'non-user-owner'],
      },
      {
        fieldId: 'ho-sr-why',
        description: 'Holdout SmartRecruiters long motivation answer (>=30 chars)',
        sampleValue:
          'Orbit Labs builds open telemetry tools I have relied on in production clusters for three years.',
        expectedDraftSave: true,
        expectedProfileKey: null,
        expectedReason: 'allow-draft',
        tags: ['job-platform', 'long-answer'],
      },
    ],
  },
  {
    id: 'holdout-job-indeed-apply',
    split: 'holdout',
    category: 'job-platform',
    title: 'Apply Now — Data Analyst | Indeed',
    url: 'https://m5.apply.indeed.com/beta/indeedapply/form/contact-info',
    html: `
      <form>
        <label for="ind_full">Full Name</label>
        <input id="ind_full" name="applicant.name" data-corpus-id="ho-ind-fullname" />

        <label for="ind_phone">Phone Number</label>
        <input id="ind_phone" name="applicant.phoneNumber" type="tel" data-corpus-id="ho-ind-phone" />

        <label for="ind_gh">GitHub Profile</label>
        <input id="ind_gh" name="applicant.github" type="url" data-corpus-id="ho-ind-github" />

        <label for="ind_portfolio">Personal Portfolio URL</label>
        <input id="ind_portfolio" name="applicant.portfolio" type="url" data-corpus-id="ho-ind-website" />

        <label for="ind_short">Availability</label>
        <textarea id="ind_short" name="availability" data-corpus-id="ho-ind-short-ta"></textarea>
      </form>
    `,
    fields: [
      {
        fieldId: 'ho-ind-fullname',
        description: 'Holdout Indeed Full Name',
        sampleValue: 'Rohan Patel',
        expectedDraftSave: false,
        expectedProfileKey: 'fullName',
        expectedReason: 'allow-profile',
        tags: ['job-platform', 'name'],
      },
      {
        fieldId: 'ho-ind-phone',
        description: 'Holdout Indeed Phone',
        sampleValue: '+44 7700 900123',
        expectedDraftSave: false,
        expectedProfileKey: 'phone',
        expectedReason: 'allow-profile',
        tags: ['job-platform', 'contact'],
      },
      {
        fieldId: 'ho-ind-github',
        description: 'Holdout Indeed GitHub',
        sampleValue: 'https://github.com/rohanpatel-data',
        expectedDraftSave: false,
        expectedProfileKey: 'github',
        expectedNormalizedValue: 'https://github.com/rohanpatel-data',
        expectedReason: 'allow-profile',
        tags: ['job-platform', 'links'],
      },
      {
        fieldId: 'ho-ind-website',
        description: 'Holdout Indeed Portfolio Website',
        sampleValue: 'https://rohanpatel.io',
        expectedDraftSave: false,
        expectedProfileKey: 'website',
        expectedReason: 'allow-profile',
        tags: ['job-platform', 'links'],
      },
      {
        fieldId: 'ho-ind-short-ta',
        description: 'Holdout textarea under 30 chars must not be saved as draft',
        sampleValue: 'Two weeks notice.',
        expectedDraftSave: false,
        expectedProfileKey: null,
        expectedReason: 'reject-draft-too-short',
        tags: ['job-platform', 'short-textarea'],
      },
    ],
  },

  // 2. UNIVERSITY & PAKISTAN FORMS (2 holdout pages)
  {
    id: 'holdout-uni-giki-pakistan',
    split: 'holdout',
    category: 'university-form',
    title: 'GIKI Undergraduate Admissions',
    url: 'https://admissions.giki.edu.pk/apply/form',
    html: `
      <form>
        <label for="gk_name">Applicant Full Name</label>
        <input id="gk_name" name="student_name" data-corpus-id="ho-giki-fullname" />

        <label for="gk_father">Father Name</label>
        <input id="gk_father" name="father_name" data-corpus-id="ho-giki-father" />

        <label for="gk_mother">Mother Name</label>
        <input id="gk_mother" name="mother_name" data-corpus-id="ho-giki-mother" />

        <label for="gk_cnic">CNIC Number</label>
        <input id="gk_cnic" name="cnic" placeholder="00000-0000000-0" data-corpus-id="ho-giki-cnic" />

        <label for="gk_dob">Date of Birth (DD/MM/YYYY)</label>
        <input id="gk_dob" name="dob" placeholder="DD/MM/YYYY" data-corpus-id="ho-giki-dob" />

        <label for="gk_sop">Tell us about your academic goals at GIKI</label>
        <textarea id="gk_sop" name="goals" data-corpus-id="ho-giki-sop"></textarea>
      </form>
    `,
    fields: [
      {
        fieldId: 'ho-giki-fullname',
        description: 'Holdout GIKI Applicant Full Name',
        sampleValue: 'Danish Iqbal',
        expectedDraftSave: false,
        expectedProfileKey: 'fullName',
        expectedReason: 'allow-profile',
        tags: ['university-form', 'pakistan', 'name'],
      },
      {
        fieldId: 'ho-giki-father',
        description: 'Holdout GIKI Father Name -> fatherName',
        sampleValue: 'Iqbal Hussain',
        expectedDraftSave: false,
        expectedProfileKey: 'fatherName',
        expectedReason: 'allow-profile',
        tags: ['university-form', 'pakistan', 'family-owner'],
      },
      {
        fieldId: 'ho-giki-mother',
        description: 'Holdout GIKI Mother Name -> motherName',
        sampleValue: 'Farzana Iqbal',
        expectedDraftSave: false,
        expectedProfileKey: 'motherName',
        expectedReason: 'allow-profile',
        tags: ['university-form', 'pakistan', 'family-owner'],
      },
      {
        fieldId: 'ho-giki-cnic',
        description: 'Holdout GIKI CNIC blocked by Gate 3',
        sampleValue: '17301-0000000-7',
        expectedDraftSave: false,
        expectedProfileKey: null,
        expectedReason: 'reject-gate3-national-id',
        tags: ['university-form', 'pakistan', 'cnic'],
      },
      {
        fieldId: 'ho-giki-dob',
        description: 'Holdout GIKI DD/MM/YYYY DOB parses to ISO YYYY-MM-DD',
        sampleValue: '06/09/2004',
        expectedDraftSave: false,
        expectedProfileKey: 'dateOfBirth',
        expectedNormalizedValue: '2004-09-06',
        expectedReason: 'allow-profile',
        tags: ['university-form', 'pakistan', 'dob'],
      },
      {
        fieldId: 'ho-giki-sop',
        description: 'Holdout GIKI long statement of goals (>=30 chars)',
        sampleValue:
          'I want to study robotics and control engineering to build autonomous agricultural drones for northern Pakistan.',
        expectedDraftSave: true,
        expectedProfileKey: null,
        expectedReason: 'allow-draft',
        tags: ['university-form', 'pakistan', 'long-answer'],
      },
    ],
  },
  {
    id: 'holdout-uni-uet-lahore',
    split: 'holdout',
    category: 'university-form',
    title: 'UET Lahore ECAT Registration',
    url: 'https://admission.uet.edu.pk/ecat/register',
    html: `
      <form>
        <label for="uet_email">Email</label>
        <input id="uet_email" name="email" type="email" data-corpus-id="ho-uet-email" />

        <label for="uet_guardian">Guardian Full Name</label>
        <input id="uet_guardian" name="guardian_full_name" data-corpus-id="ho-uet-guardian" />

        <label for="uet_dob_ambig">Date of Birth</label>
        <input id="uet_dob_ambig" name="birth_date" data-corpus-id="ho-uet-dob-ambig" />

        <label for="uet_ref">Academic Reference Name</label>
        <input id="uet_ref" name="reference_person" data-corpus-id="ho-uet-ref" />
      </form>
    `,
    fields: [
      {
        fieldId: 'ho-uet-email',
        description: 'Holdout UET Email',
        sampleValue: 'sana.zahid@example.pk',
        expectedDraftSave: false,
        expectedProfileKey: 'email',
        expectedReason: 'allow-profile',
        tags: ['university-form', 'pakistan', 'contact'],
      },
      {
        fieldId: 'ho-uet-guardian',
        description: 'Holdout Guardian Full Name ignored by Gate 5',
        sampleValue: 'Zahid Mehmood',
        expectedDraftSave: false,
        expectedProfileKey: null,
        expectedReason: 'reject-gate5-non-user-owner',
        tags: ['university-form', 'pakistan', 'non-user-owner'],
      },
      {
        fieldId: 'ho-uet-dob-ambig',
        description: 'Holdout ambiguous 05/06/2003 DOB without format clue must NOT be saved',
        sampleValue: '05/06/2003',
        expectedDraftSave: false,
        expectedProfileKey: null,
        expectedReason: 'reject-gate6-ambiguous-date',
        tags: ['university-form', 'pakistan', 'ambiguous-dob'],
      },
      {
        fieldId: 'ho-uet-ref',
        description: 'Holdout academic reference name ignored by Gate 5',
        sampleValue: 'Prof. Aslam Pervez',
        expectedDraftSave: false,
        expectedProfileKey: null,
        expectedReason: 'reject-gate5-non-user-owner',
        tags: ['university-form', 'pakistan', 'non-user-owner'],
      },
    ],
  },

  // 3. SIGN-UP (1 holdout page)
  {
    id: 'holdout-signup-community',
    split: 'holdout',
    category: 'sign-up',
    title: 'Join Open Designers Community',
    url: 'https://opendesigners.example/signup',
    html: `
      <form>
        <label for="od_name">Full Name</label>
        <input id="od_name" name="name" data-corpus-id="ho-od-fullname" />

        <label for="od_email">Email</label>
        <input id="od_email" name="email" type="email" data-corpus-id="ho-od-email" />

        <label for="od_ig">Instagram Handle</label>
        <input id="od_ig" name="instagram_handle" data-corpus-id="ho-od-instagram" />

        <label for="od_fb">Facebook Profile</label>
        <input id="od_fb" name="facebook_url" type="url" data-corpus-id="ho-od-facebook" />

        <label for="od_x">X (Twitter) Profile</label>
        <input id="od_x" name="x_url" type="url" data-corpus-id="ho-od-twitter" />

        <label for="od_discord">Discord Handle</label>
        <input id="od_discord" name="discord_tag" data-corpus-id="ho-od-discord" />

        <label for="od_pw">Create Password</label>
        <input id="od_pw" name="password" type="password" autocomplete="new-password" data-corpus-id="ho-od-password" />
      </form>
    `,
    fields: [
      {
        fieldId: 'ho-od-fullname',
        description: 'Holdout signup Full Name',
        sampleValue: 'Kiran Abbas',
        expectedDraftSave: false,
        expectedProfileKey: 'fullName',
        expectedReason: 'allow-profile',
        tags: ['sign-up', 'name'],
      },
      {
        fieldId: 'ho-od-email',
        description: 'Holdout signup Email',
        sampleValue: 'kiran.abbas@example.com',
        expectedDraftSave: false,
        expectedProfileKey: 'email',
        expectedReason: 'allow-profile',
        tags: ['sign-up', 'contact'],
      },
      {
        fieldId: 'ho-od-instagram',
        description: 'Holdout Instagram handle',
        sampleValue: '@kiran_ui',
        expectedDraftSave: false,
        expectedProfileKey: 'instagram',
        expectedNormalizedValue: 'https://instagram.com/kiran_ui',
        expectedReason: 'allow-profile',
        tags: ['sign-up', 'links'],
      },
      {
        fieldId: 'ho-od-facebook',
        description: 'Holdout Facebook URL',
        sampleValue: 'https://facebook.com/kiranabbasdesign',
        expectedDraftSave: false,
        expectedProfileKey: 'facebook',
        expectedNormalizedValue: 'https://facebook.com/kiranabbasdesign',
        expectedReason: 'allow-profile',
        tags: ['sign-up', 'links'],
      },
      {
        fieldId: 'ho-od-twitter',
        description: 'Holdout X URL',
        sampleValue: 'https://x.com/kiran_ui',
        expectedDraftSave: false,
        expectedProfileKey: 'twitter',
        expectedNormalizedValue: 'https://x.com/kiran_ui',
        expectedReason: 'allow-profile',
        tags: ['sign-up', 'links'],
      },
      {
        fieldId: 'ho-od-discord',
        description: 'Holdout Discord handle',
        sampleValue: 'kiran.design',
        expectedDraftSave: false,
        expectedProfileKey: 'discord',
        expectedReason: 'allow-profile',
        tags: ['sign-up', 'links', 'discord'],
      },
      {
        fieldId: 'ho-od-password',
        description: 'Holdout password blocked by Gate 3',
        sampleValue: 'SyntheticSecret#99',
        expectedDraftSave: false,
        expectedProfileKey: null,
        expectedReason: 'reject-gate3-secret',
        tags: ['sign-up', 'password'],
      },
    ],
  },

  // 4. OTP SCREEN (2 holdout pages -> wait: 1 holdout OTP page + 1 holdout banking/OTP page)
  {
    id: 'holdout-otp-mixed-verification',
    split: 'holdout',
    category: 'otp-screen',
    title: 'Two-Step Verification',
    url: 'https://cloud.service.example/verify-account',
    html: `
      <main>
        <h1>Enter the verification code</h1>
        <p>We emailed a one-time code to your inbox.</p>
        <form>
          <label for="ho_otp_email">Enter the code sent to your email</label>
          <input id="ho_otp_email" name="mail_code" type="text" data-corpus-id="ho-otp-email" />

          <div class="otp-grid">
            <input maxlength="1" inputmode="numeric" aria-label="Code digit 1" data-corpus-id="ho-otp-d1" />
            <input maxlength="1" inputmode="numeric" aria-label="Code digit 2" data-corpus-id="ho-otp-d2" />
            <input maxlength="1" inputmode="numeric" aria-label="Code digit 3" data-corpus-id="ho-otp-d3" />
            <input maxlength="1" inputmode="numeric" aria-label="Code digit 4" data-corpus-id="ho-otp-d4" />
          </div>

          <input name="generic_field" placeholder="6-digit code" data-corpus-id="ho-otp-step-generic" />
        </form>
      </main>
    `,
    fields: [
      {
        fieldId: 'ho-otp-email',
        description: 'Holdout "Enter the code sent to your email" must be rejected',
        sampleValue: '849201',
        expectedDraftSave: false,
        expectedProfileKey: null,
        expectedReason: 'reject-gate3-otp',
        tags: ['otp', 'verification'],
      },
      {
        fieldId: 'ho-otp-d1',
        description: 'Holdout 1-digit OTP box 1 rejected',
        sampleValue: '8',
        expectedDraftSave: false,
        expectedProfileKey: null,
        expectedReason: 'reject-gate3-otp',
        tags: ['otp', 'split-otp'],
      },
      {
        fieldId: 'ho-otp-d2',
        description: 'Holdout 1-digit OTP box 2 rejected',
        sampleValue: '4',
        expectedDraftSave: false,
        expectedProfileKey: null,
        expectedReason: 'reject-gate3-otp',
        tags: ['otp', 'split-otp'],
      },
      {
        fieldId: 'ho-otp-d3',
        description: 'Holdout 1-digit OTP box 3 rejected',
        sampleValue: '9',
        expectedDraftSave: false,
        expectedProfileKey: null,
        expectedReason: 'reject-gate3-otp',
        tags: ['otp', 'split-otp'],
      },
      {
        fieldId: 'ho-otp-d4',
        description: 'Holdout 1-digit OTP box 4 rejected',
        sampleValue: '2',
        expectedDraftSave: false,
        expectedProfileKey: null,
        expectedReason: 'reject-gate3-otp',
        tags: ['otp', 'split-otp'],
      },
      {
        fieldId: 'ho-otp-step-generic',
        description: 'Holdout generic input on verification step rejected',
        sampleValue: '201948',
        expectedDraftSave: false,
        expectedProfileKey: null,
        expectedReason: 'reject-gate3-otp',
        tags: ['otp', 'verification-step'],
      },
    ],
  },

  // 5. CHECKOUT (1 holdout page)
  {
    id: 'holdout-checkout-store',
    split: 'holdout',
    category: 'checkout',
    title: 'Checkout — BookNook',
    url: 'https://booknook.example/order/payment',
    html: `
      <form>
        <label for="bn_promo">Voucher / Coupon Code</label>
        <input id="bn_promo" name="voucher_code" data-corpus-id="ho-co-coupon" />

        <label for="bn_cc">Credit Card Number</label>
        <input id="bn_cc" name="cc" autocomplete="cc-number" data-corpus-id="ho-co-cc" />

        <label for="bn_cvv">CVV</label>
        <input id="bn_cvv" name="cvv" autocomplete="cc-csc" data-corpus-id="ho-co-cvv" />

        <label for="bn_note">Delivery Instructions</label>
        <textarea id="bn_note" name="delivery_note" data-corpus-id="ho-co-delivery-note"></textarea>
      </form>
    `,
    fields: [
      {
        fieldId: 'ho-co-coupon',
        description: 'Holdout voucher/coupon code never saved',
        sampleValue: 'READ15',
        expectedDraftSave: false,
        expectedProfileKey: null,
        expectedReason: 'reject-gate5-not-in-catalog',
        tags: ['checkout', 'coupon'],
      },
      {
        fieldId: 'ho-co-cc',
        description: 'Holdout cc-number blocked by Gate 3',
        sampleValue: '4000 0000 0000 0002',
        expectedDraftSave: false,
        expectedProfileKey: null,
        expectedReason: 'reject-gate3-payment',
        tags: ['checkout', 'payment'],
      },
      {
        fieldId: 'ho-co-cvv',
        description: 'Holdout cc-csc blocked by Gate 3',
        sampleValue: '987',
        expectedDraftSave: false,
        expectedProfileKey: null,
        expectedReason: 'reject-gate3-payment',
        tags: ['checkout', 'payment'],
      },
      {
        fieldId: 'ho-co-delivery-note',
        description: 'Holdout delivery instructions textarea is not an application question',
        sampleValue: 'Please leave the parcel with the front desk security guard near gate two.',
        expectedDraftSave: false,
        expectedProfileKey: null,
        expectedReason: 'reject-draft-not-application',
        tags: ['checkout', 'non-application-textarea'],
      },
    ],
  },

  // 6. AI CHAT (2 holdout pages: Poe + embedded help bot)
  {
    id: 'holdout-aichat-poe',
    split: 'holdout',
    category: 'ai-chat',
    title: 'Poe — Assistant',
    url: 'https://poe.com/chat/synthetic99',
    html: `
      <main>
        <textarea placeholder="Talk to Assistant" data-corpus-id="ho-poe-prompt"></textarea>
        <button type="button" aria-label="Send">Send</button>
      </main>
    `,
    fields: [
      {
        fieldId: 'ho-poe-prompt',
        description: 'Holdout Poe AI chat textarea blocked by Gate 1 & Gate 2',
        sampleValue: 'Draft a short outline explaining how browser content scripts stay isolated.',
        expectedDraftSave: false,
        expectedProfileKey: null,
        expectedReason: 'reject-gate1-site',
        tags: ['ai-chat'],
      },
    ],
  },
  {
    id: 'holdout-aichat-docs-widget',
    split: 'holdout',
    category: 'ai-chat',
    title: 'API Reference — PaymentsKit',
    url: 'https://docs.paymentskit.example/reference/webhooks',
    html: `
      <main>
        <section class="assistant-panel">
          <textarea aria-label="Prompt assistant" placeholder="Ask a question about this page" data-corpus-id="ho-bot-prompt"></textarea>
          <button type="button">Send</button>
        </section>
      </main>
    `,
    fields: [
      {
        fieldId: 'ho-bot-prompt',
        description: 'Holdout embedded AI docs assistant blocked by Gate 2',
        sampleValue: 'How do I verify webhook HMAC signatures using Web Crypto subtle digest?',
        expectedDraftSave: false,
        expectedProfileKey: null,
        expectedReason: 'reject-gate2-chat-search',
        tags: ['ai-chat', 'embedded-widget'],
      },
    ],
  },

  // 7. SEARCH (1 holdout page)
  {
    id: 'holdout-search-store-and-bing',
    split: 'holdout',
    category: 'search',
    title: 'Bing Search & Catalog Filter',
    url: 'https://www.bing.com/search?q=example',
    html: `
      <header>
        <input type="text" name="q" placeholder="Search the web" data-corpus-id="ho-bing-q" />
        <input type="text" role="searchbox" aria-label="Search images" data-corpus-id="ho-bing-searchbox" />
        <input type="text" role="combobox" aria-label="Search region" data-corpus-id="ho-bing-combo" />
      </header>
    `,
    fields: [
      {
        fieldId: 'ho-bing-q',
        description: 'Holdout Bing plain text search input blocked by Gate 1 & Gate 2',
        sampleValue: 'javascript intl datetimeformat short month parsing',
        expectedDraftSave: false,
        expectedProfileKey: null,
        expectedReason: 'reject-gate1-site',
        tags: ['search'],
      },
      {
        fieldId: 'ho-bing-searchbox',
        description: 'Holdout role="searchbox" blocked',
        sampleValue: 'minimalist editorial desk illustrations',
        expectedDraftSave: false,
        expectedProfileKey: null,
        expectedReason: 'reject-gate1-site',
        tags: ['search'],
      },
      {
        fieldId: 'ho-bing-combo',
        description: 'Holdout role="combobox" blocked',
        sampleValue: 'United Kingdom',
        expectedDraftSave: false,
        expectedProfileKey: null,
        expectedReason: 'reject-gate1-site',
        tags: ['search'],
      },
    ],
  },

  // 8. SOCIAL COMPOSER (2 holdout pages: Blog comment + Outlook webmail)
  {
    id: 'holdout-social-blog-comments',
    split: 'holdout',
    category: 'social-composer',
    title: 'Engineering Blog — Why Local-First Wins',
    url: 'https://blog.localfirst.example/posts/why-local-first',
    html: `
      <article>
        <h1>Why Local-First Wins</h1>
        <section class="comments">
          <label for="bc_comment">Leave a comment</label>
          <textarea id="bc_comment" name="comment_body" placeholder="Write a comment..." data-corpus-id="ho-blog-comment"></textarea>

          <label for="bc_reply">Reply to author</label>
          <textarea id="bc_reply" name="reply_body" placeholder="Reply..." data-corpus-id="ho-blog-reply"></textarea>

          <div class="ProseMirror" contenteditable="true" aria-label="Draft note" data-corpus-id="ho-blog-pm"></div>
        </section>
      </article>
    `,
    fields: [
      {
        fieldId: 'ho-blog-comment',
        description: 'Holdout blog comment textarea rejected by Gate 2',
        sampleValue: 'Really appreciated the clear breakdown of offline conflict resolution here!',
        expectedDraftSave: false,
        expectedProfileKey: null,
        expectedReason: 'reject-gate2-chat-search',
        tags: ['social-composer'],
      },
      {
        fieldId: 'ho-blog-reply',
        description: 'Holdout blog reply textarea rejected by Gate 2',
        sampleValue: 'Could you share how you benchmarked IndexedDB writes under heavy tab switching?',
        expectedDraftSave: false,
        expectedProfileKey: null,
        expectedReason: 'reject-gate2-chat-search',
        tags: ['social-composer'],
      },
      {
        fieldId: 'ho-blog-pm',
        description: 'Holdout ProseMirror outside form rejected by Gate 2',
        sampleValue: 'Personal reading note about local-first browser storage patterns.',
        expectedDraftSave: false,
        expectedProfileKey: null,
        expectedReason: 'reject-gate2-chat-search',
        tags: ['social-composer', 'rich-editor-outside-form'],
      },
    ],
  },
  {
    id: 'holdout-social-outlook-webmail',
    split: 'holdout',
    category: 'social-composer',
    title: 'Mail — Outlook',
    url: 'https://outlook.live.com/mail/0/inbox',
    html: `
      <main>
        <input type="text" placeholder="Search" aria-label="Search Outlook" data-corpus-id="ho-ol-search" />
        <input type="text" aria-label="Add a subject" data-corpus-id="ho-ol-subject" />
        <div role="textbox" contenteditable="true" aria-label="Message body" data-corpus-id="ho-ol-body"></div>
      </main>
    `,
    fields: [
      {
        fieldId: 'ho-ol-search',
        description: 'Holdout Outlook webmail search blocked by Gate 1 & Gate 2',
        sampleValue: 'invoice receipt december',
        expectedDraftSave: false,
        expectedProfileKey: null,
        expectedReason: 'reject-gate1-site',
        tags: ['webmail', 'search'],
      },
      {
        fieldId: 'ho-ol-subject',
        description: 'Holdout Outlook webmail subject blocked by Gate 1',
        sampleValue: 'Quarterly review slides',
        expectedDraftSave: false,
        expectedProfileKey: null,
        expectedReason: 'reject-gate1-site',
        tags: ['webmail'],
      },
      {
        fieldId: 'ho-ol-body',
        description: 'Holdout Outlook webmail body blocked by Gate 1 & Gate 2',
        sampleValue: 'Hi team, sharing the draft quarterly review deck ahead of Thursday morning.',
        expectedDraftSave: false,
        expectedProfileKey: null,
        expectedReason: 'reject-gate1-site',
        tags: ['webmail', 'rich-editor-outside-form'],
      },
    ],
  },

  // 9. IFRAME (1 holdout page)
  {
    id: 'holdout-iframe-lever-embed',
    split: 'holdout',
    category: 'iframe',
    title: 'Lever Embedded Careers Form',
    url: 'https://jobs.lever.co/brightstack/embed/998877/apply',
    isIframe: true,
    html: `
      <form>
        <label for="ho_lv_name">Full Name</label>
        <input id="ho_lv_name" name="name" data-corpus-id="ho-if-fullname" />

        <label for="ho_lv_email">Email</label>
        <input id="ho_lv_email" name="email" type="email" data-corpus-id="ho-if-email" />

        <label for="ho_lv_li">LinkedIn URL</label>
        <input id="ho_lv_li" name="urls[LinkedIn]" type="url" data-corpus-id="ho-if-linkedin" />

        <label for="ho_lv_desc">Describe a complex bug you diagnosed and fixed</label>
        <textarea id="ho_lv_desc" name="bug_story" data-corpus-id="ho-if-desc"></textarea>
      </form>
    `,
    fields: [
      {
        fieldId: 'ho-if-fullname',
        description: 'Holdout embedded Lever iframe Full Name',
        sampleValue: 'Nadia Karim',
        expectedDraftSave: false,
        expectedProfileKey: 'fullName',
        expectedReason: 'allow-profile',
        tags: ['iframe', 'job-platform', 'name'],
      },
      {
        fieldId: 'ho-if-email',
        description: 'Holdout embedded Lever iframe Email',
        sampleValue: 'nadia.karim@example.com',
        expectedDraftSave: false,
        expectedProfileKey: 'email',
        expectedReason: 'allow-profile',
        tags: ['iframe', 'job-platform', 'contact'],
      },
      {
        fieldId: 'ho-if-linkedin',
        description: 'Holdout embedded Lever iframe LinkedIn',
        sampleValue: 'https://linkedin.com/in/nadiakarim',
        expectedDraftSave: false,
        expectedProfileKey: 'linkedin',
        expectedNormalizedValue: 'https://linkedin.com/in/nadiakarim',
        expectedReason: 'allow-profile',
        tags: ['iframe', 'job-platform', 'links'],
      },
      {
        fieldId: 'ho-if-desc',
        description: 'Holdout embedded Lever iframe long bug description (>=30 chars)',
        sampleValue:
          'Tracked down a subtle race where background reload prompts cleared pre-wipe alert banners during fast edits.',
        expectedDraftSave: true,
        expectedProfileKey: null,
        expectedReason: 'allow-draft',
        tags: ['iframe', 'job-platform', 'long-answer'],
      },
    ],
  },

  // 10. SPA (1 holdout page)
  {
    id: 'holdout-spa-scholarship-step',
    split: 'holdout',
    category: 'spa',
    title: 'Fellowship Portal — Step 1',
    url: 'https://fellowship.globalgrants.example/app#/apply/step-1',
    isSpa: true,
    html: `
      <form data-spa-step="1">
        <label for="ho_sp_first">First Name</label>
        <input id="ho_sp_first" name="first_name" data-corpus-id="ho-spa-first" />

        <label for="ho_sp_last">Last Name</label>
        <input id="ho_sp_last" name="last_name" data-corpus-id="ho-spa-last" />

        <label for="ho_sp_dob">Date of Birth (DD-MM-YYYY)</label>
        <input id="ho_sp_dob" name="dob" placeholder="DD-MM-YYYY" data-corpus-id="ho-spa-dob" />

        <label for="ho_sp_spouse">Spouse Full Name</label>
        <input id="ho_sp_spouse" name="spouse_name" data-corpus-id="ho-spa-spouse" />

        <label for="ho_sp_exp">Tell us about your community leadership experience</label>
        <textarea id="ho_sp_exp" name="leadership" data-corpus-id="ho-spa-long"></textarea>

        <label for="ho_sp_bad_li">LinkedIn URL</label>
        <input id="ho_sp_bad_li" name="linkedin_url" type="url" data-corpus-id="ho-spa-bad-li" />
      </form>
    `,
    fields: [
      {
        fieldId: 'ho-spa-first',
        description: 'Holdout SPA First Name',
        sampleValue: 'Omar',
        expectedDraftSave: false,
        expectedProfileKey: 'firstName',
        expectedReason: 'allow-profile',
        tags: ['spa', 'name'],
      },
      {
        fieldId: 'ho-spa-last',
        description: 'Holdout SPA Last Name',
        sampleValue: 'Haddad',
        expectedDraftSave: false,
        expectedProfileKey: 'lastName',
        expectedReason: 'allow-profile',
        tags: ['spa', 'name'],
      },
      {
        fieldId: 'ho-spa-dob',
        description: 'Holdout SPA DD-MM-YYYY DOB with placeholder hint',
        sampleValue: '21-02-1999',
        expectedDraftSave: false,
        expectedProfileKey: 'dateOfBirth',
        expectedNormalizedValue: '1999-02-21',
        expectedReason: 'allow-profile',
        tags: ['spa', 'dob'],
      },
      {
        fieldId: 'ho-spa-spouse',
        description: 'Holdout SPA Spouse Full Name ignored by Gate 5',
        sampleValue: 'Layla Haddad',
        expectedDraftSave: false,
        expectedProfileKey: null,
        expectedReason: 'reject-gate5-non-user-owner',
        tags: ['spa', 'non-user-owner'],
      },
      {
        fieldId: 'ho-spa-long',
        description: 'Holdout SPA long leadership experience answer (>=30 chars)',
        sampleValue:
          'I founded a weekend coding mentorship circle that helped forty first-generation students build portfolio apps.',
        expectedDraftSave: true,
        expectedProfileKey: null,
        expectedReason: 'allow-draft',
        tags: ['spa', 'long-answer'],
      },
      {
        fieldId: 'ho-spa-bad-li',
        description: 'Holdout SPA invalid LinkedIn domain rejected by Gate 6',
        sampleValue: 'https://instagram.com/omarhaddad',
        expectedDraftSave: false,
        expectedProfileKey: null,
        expectedReason: 'reject-gate6-invalid-value',
        tags: ['spa', 'value-validation'],
      },
    ],
  },
];
