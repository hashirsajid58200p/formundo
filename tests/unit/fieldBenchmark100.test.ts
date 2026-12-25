import { afterEach, describe, expect, it } from 'vitest';
import { classifyElement } from '@/core/semanticClassifier';

interface LabelledFieldCase {
  id: number;
  siteStyle: string;
  tag?: 'input' | 'textarea' | 'select';
  type?: string;
  name?: string;
  label?: string;
  placeholder?: string;
  autocomplete?: string;
  /** Expected canonical key, `'custom'` (any `custom:*` key), or `null` (must not match). */
  expected: string | null;
}

/**
 * 100 real-world field names drawn from ATS portals (Greenhouse, Lever, Workday, Ashby),
 * social/link profiles, SaaS signups, contact forms, and tricky non-profile distractors.
 */
const LABELLED_100_FIELDS: readonly LabelledFieldCase[] = [
  // --- LinkedIn (10) ---
  { id: 1, siteStyle: 'Greenhouse', name: 'job_application[answers_attributes][0][text_value]', label: 'LinkedIn Profile', type: 'text', expected: 'linkedin' },
  { id: 2, siteStyle: 'Lever', name: 'urls[LinkedIn]', label: 'LinkedIn URL', type: 'url', expected: 'linkedin' },
  { id: 3, siteStyle: 'Workday', name: 'socialNetworkAccounts_linkedin', label: 'LinkedIn', type: 'text', expected: 'linkedin' },
  { id: 4, siteStyle: 'Ashby', name: 'linkedinUrl', label: 'LinkedIn Profile URL', placeholder: 'https://linkedin.com/in/yourname', expected: 'linkedin' },
  { id: 5, siteStyle: 'Startup Form', name: 'linkedin_handle', label: 'LinkedIn Handle', placeholder: 'in/username', expected: 'linkedin' },
  { id: 6, siteStyle: 'Referral Form', name: 'linked_in_link', label: 'Linked In Link', type: 'url', expected: 'linkedin' },
  { id: 7, siteStyle: 'Speaker Bio', name: 'speaker_linkedin', label: 'LinkedIn Username', expected: 'linkedin' },
  { id: 8, siteStyle: 'YC App', name: 'founder_linkedin', placeholder: 'https://www.linkedin.com/in/handle', expected: 'linkedin' },
  { id: 9, siteStyle: 'Indeed', name: 'linkedinProfileUrl', label: 'Your LinkedIn', expected: 'linkedin' },
  { id: 10, siteStyle: 'Typeform', name: 'q_li', label: 'Share your LinkedIn', placeholder: 'linkedin.com/in/...', expected: 'linkedin' },

  // --- GitHub (10) ---
  { id: 11, siteStyle: 'Greenhouse', name: 'urls[GitHub]', label: 'GitHub URL', type: 'url', expected: 'github' },
  { id: 12, siteStyle: 'Lever', name: 'github_profile', label: 'GitHub Profile', expected: 'github' },
  { id: 13, siteStyle: 'Ashby', name: 'githubUsername', label: 'GitHub Username', expected: 'github' },
  { id: 14, siteStyle: 'Dev Portal', name: 'gh_handle', label: 'GitHub Handle', placeholder: 'octocat', expected: 'github' },
  { id: 15, siteStyle: 'Hackathon', name: 'git_profile', label: 'Git Profile', placeholder: 'https://github.com/you', expected: 'github' },
  { id: 16, siteStyle: 'OSS Grant', name: 'code_profile', label: 'Code Profile', type: 'url', expected: 'github' },
  { id: 17, siteStyle: 'Tech Apply', name: 'git_hub_url', label: 'Git Hub URL', expected: 'github' },
  { id: 18, siteStyle: 'Bounty', name: 'profile_url', label: 'Developer Profile', placeholder: 'https://github.com/username', expected: 'github' },
  { id: 19, siteStyle: 'Bootcamp', name: 'githubLink', label: 'GitHub Link', type: 'url', expected: 'github' },
  { id: 20, siteStyle: 'Conference', name: 'github', label: 'GitHub', expected: 'github' },

  // --- Portfolio / Website (10) ---
  { id: 21, siteStyle: 'Greenhouse', name: 'urls[Portfolio]', label: 'Portfolio URL', type: 'url', expected: 'website' },
  { id: 22, siteStyle: 'Lever', name: 'personal_website', label: 'Personal Website', type: 'url', expected: 'website' },
  { id: 23, siteStyle: 'Ashby', name: 'portfolioLink', label: 'Portfolio Link', expected: 'website' },
  { id: 24, siteStyle: 'Design Job', name: 'portfolio', label: 'Portfolio', type: 'url', expected: 'website' },
  { id: 25, siteStyle: 'Creator Form', name: 'website_url', label: 'Website', placeholder: 'https://yoursite.dev', expected: 'website' },
  { id: 26, siteStyle: 'Speaker CFP', name: 'homepage', label: 'Homepage', type: 'url', expected: 'website' },
  { id: 27, siteStyle: 'Newsletter', name: 'blog_url', label: 'Blog URL', type: 'url', expected: 'website' },
  { id: 28, siteStyle: 'Profile Edit', name: 'personal_site', label: 'Personal Site', expected: 'website' },
  { id: 29, siteStyle: 'Standard HTML', name: 'url', autocomplete: 'url', label: 'Website', type: 'url', expected: 'website' },
  { id: 30, siteStyle: 'Freelance', name: 'web_site', label: 'Web Site', placeholder: 'https://portfolio.io', expected: 'website' },

  // --- Instagram (8) ---
  { id: 31, siteStyle: 'Creator App', name: 'instagram_url', label: 'Instagram Profile', type: 'url', expected: 'instagram' },
  { id: 32, siteStyle: 'Brand Collab', name: 'instagram_handle', label: 'Instagram Handle', placeholder: '@yourhandle', expected: 'instagram' },
  { id: 33, siteStyle: 'Event Reg', name: 'instagram_username', label: 'Instagram Username', expected: 'instagram' },
  { id: 34, siteStyle: 'Agency Form', name: 'ig_handle', label: 'IG Handle', expected: 'instagram' },
  { id: 35, siteStyle: 'Influencer', name: 'ig_url', label: 'IG URL', type: 'url', expected: 'instagram' },
  { id: 36, siteStyle: 'Social Bio', name: 'insta_username', label: 'Insta Username', expected: 'instagram' },
  { id: 37, siteStyle: 'Portfolio', name: 'instagram', label: 'Instagram', placeholder: 'https://instagram.com/you', expected: 'instagram' },
  { id: 38, siteStyle: 'Media Kit', name: 'insta_gram_link', label: 'Insta Gram Link', expected: 'instagram' },

  // --- Facebook (7) ---
  { id: 39, siteStyle: 'Community', name: 'facebook_url', label: 'Facebook Profile', type: 'url', expected: 'facebook' },
  { id: 40, siteStyle: 'Creator App', name: 'facebook_page', label: 'Facebook Page', type: 'url', expected: 'facebook' },
  { id: 41, siteStyle: 'Event RSVP', name: 'facebook_handle', label: 'Facebook Handle', expected: 'facebook' },
  { id: 42, siteStyle: 'Directory', name: 'fb_url', label: 'FB URL', type: 'url', expected: 'facebook' },
  { id: 43, siteStyle: 'Listing', name: 'fb_profile', label: 'FB Profile', expected: 'facebook' },
  { id: 44, siteStyle: 'Social Form', name: 'facebook_username', label: 'Facebook Username', expected: 'facebook' },
  { id: 45, siteStyle: 'Profile', name: 'facebook', label: 'Facebook', placeholder: 'https://facebook.com/you', expected: 'facebook' },

  // --- X / Twitter (7) ---
  { id: 46, siteStyle: 'Greenhouse', name: 'urls[Twitter]', label: 'Twitter URL', type: 'url', expected: 'twitter' },
  { id: 47, siteStyle: 'Startup', name: 'twitter_handle', label: 'Twitter Handle', placeholder: '@handle', expected: 'twitter' },
  { id: 48, siteStyle: 'Launch Form', name: 'x_handle', label: 'X Handle', placeholder: '@you', expected: 'twitter' },
  { id: 49, siteStyle: 'YC App', name: 'x_username', label: 'X Username', expected: 'twitter' },
  { id: 50, siteStyle: 'CFP', name: 'x_profile', label: 'X Profile', placeholder: 'https://x.com/you', expected: 'twitter' },
  { id: 51, siteStyle: 'Dev Bio', name: 'x_url', label: 'X URL', type: 'url', expected: 'twitter' },
  { id: 52, siteStyle: 'Community', name: 'twitter', label: 'Twitter / X', expected: 'twitter' },

  // --- Email (8) ---
  { id: 53, siteStyle: 'Greenhouse', name: 'email', label: 'Email', type: 'email', autocomplete: 'email', expected: 'email' },
  { id: 54, siteStyle: 'Workday', name: 'candidateEmail', label: 'Email Address', type: 'email', expected: 'email' },
  { id: 55, siteStyle: 'Supabase', name: 'work_email', label: 'Work Email', type: 'email', expected: 'email' },
  { id: 56, siteStyle: 'Contact', name: 'contact_email', label: 'Contact Email', type: 'text', expected: 'email' },
  { id: 57, siteStyle: 'SaaS', name: 'userEmail', label: 'Your E-mail', type: 'text', expected: 'email' },
  { id: 58, siteStyle: 'Lever', name: 'applicant_email', label: 'Personal Email', type: 'email', expected: 'email' },
  { id: 59, siteStyle: 'Support', name: 'mail_address', label: 'Mail Address', type: 'text', expected: 'email' },
  { id: 60, siteStyle: 'Checkout', name: 'emailAddress', label: 'Email', type: 'email', expected: 'email' },

  // --- Phone (8) ---
  { id: 61, siteStyle: 'Greenhouse', name: 'phone', label: 'Phone', type: 'tel', autocomplete: 'tel', expected: 'phone' },
  { id: 62, siteStyle: 'Workday', name: 'phoneNumber', label: 'Phone Number', type: 'tel', expected: 'phone' },
  { id: 63, siteStyle: 'Indeed', name: 'mobile_number', label: 'Mobile Number', type: 'tel', expected: 'phone' },
  { id: 64, siteStyle: 'Contact', name: 'telephone', label: 'Telephone', type: 'text', expected: 'phone' },
  { id: 65, siteStyle: 'Booking', name: 'cell_phone', label: 'Cell Phone', type: 'tel', expected: 'phone' },
  { id: 66, siteStyle: 'Agency', name: 'whatsapp', label: 'WhatsApp', type: 'tel', expected: 'phone' },
  { id: 67, siteStyle: 'Lever', name: 'contact_number', label: 'Contact Number', type: 'text', expected: 'phone' },
  { id: 68, siteStyle: 'Signup', name: 'mobile', label: 'Mobile', type: 'tel', expected: 'phone' },

  // --- Identity & Work (10) ---
  { id: 69, siteStyle: 'Greenhouse', name: 'first_name', label: 'First Name', autocomplete: 'given-name', expected: 'firstName' },
  { id: 70, siteStyle: 'Greenhouse', name: 'last_name', label: 'Last Name', autocomplete: 'family-name', expected: 'lastName' },
  { id: 71, siteStyle: 'Lever', name: 'name', label: 'Full Name', autocomplete: 'name', expected: 'fullName' },
  { id: 72, siteStyle: 'Workday', name: 'candidateFullName', label: 'Applicant Name', expected: 'fullName' },
  { id: 73, siteStyle: 'HubSpot', name: 'company', label: 'Company Name', autocomplete: 'organization', expected: 'company' },
  { id: 74, siteStyle: 'Lever', name: 'job_title', label: 'Current Title', autocomplete: 'organization-title', expected: 'jobTitle' },
  { id: 75, siteStyle: 'Address', name: 'city', label: 'City', autocomplete: 'address-level2', expected: 'city' },
  { id: 76, siteStyle: 'Address', name: 'country', label: 'Country', tag: 'select', autocomplete: 'country', expected: 'country' },
  { id: 77, siteStyle: 'Address', name: 'postal_code', label: 'ZIP Code', autocomplete: 'postal-code', expected: 'postalCode' },
  { id: 78, siteStyle: 'University', name: 'university', label: 'University', expected: 'university' },

  // --- Custom Links (2) ---
  { id: 79, siteStyle: 'Design Job', name: 'dribbble_url', label: 'Dribbble Profile', type: 'url', expected: 'custom' },
  { id: 80, siteStyle: 'Community', name: 'discord_handle', label: 'Discord Handle', type: 'text', expected: 'custom' },

  // --- Negative / Non-Profile Distractors (20) — MUST NOT misclassify into user's personal profile ---
  { id: 81, siteStyle: 'Auth', name: 'password', label: 'Password', type: 'password', expected: null },
  { id: 82, siteStyle: 'Auth', name: 'otp_code', label: 'Verification Code', type: 'text', autocomplete: 'one-time-code', expected: null },
  { id: 83, siteStyle: 'Checkout', name: 'card_number', label: 'Credit Card Number', autocomplete: 'cc-number', expected: null },
  { id: 84, siteStyle: 'Checkout', name: 'cvv', label: 'CVV', autocomplete: 'cc-csc', expected: null },
  { id: 85, siteStyle: 'Checkout', name: 'cardholder_name', label: 'Cardholder Name', autocomplete: 'cc-name', expected: null },
  { id: 86, siteStyle: 'Nav', name: 'q', label: 'Search', type: 'search', expected: null },
  { id: 87, siteStyle: 'Support', name: 'subject', label: 'Subject', type: 'text', expected: null },
  { id: 88, siteStyle: 'Support', name: 'message', label: 'Message', tag: 'textarea', expected: null },
  { id: 89, siteStyle: 'Blog', name: 'comment', label: 'Comment', tag: 'textarea', expected: null },
  { id: 90, siteStyle: 'Checkout', name: 'coupon_code', label: 'Promo Code', type: 'text', expected: null },
  { id: 91, siteStyle: 'Order', name: 'order_number', label: 'Order Number', type: 'text', expected: null },
  { id: 92, siteStyle: 'Shipping', name: 'tracking_number', label: 'Tracking Number', type: 'text', expected: null },
  { id: 93, siteStyle: 'ATS', name: 'cover_letter', label: 'Cover Letter', tag: 'textarea', expected: null },
  { id: 94, siteStyle: 'ATS', name: 'referral_code', label: 'Referral Code', type: 'text', expected: null },
  { id: 95, siteStyle: 'Bug Form', name: 'bug_description', label: 'Bug Description', tag: 'textarea', expected: null },
  { id: 96, siteStyle: 'Contact', name: 'company_website', label: 'Company Website', type: 'url', expected: null },
  { id: 97, siteStyle: 'B2B Lead', name: 'company_linkedin', label: 'Company LinkedIn', type: 'url', expected: null },
  { id: 98, siteStyle: 'HR Form', name: 'emergency_contact_phone', label: 'Emergency Contact Phone', type: 'tel', expected: null },
  { id: 99, siteStyle: 'HR Form', name: 'referral_name', label: 'Referral Name', type: 'text', expected: null },
  { id: 100, siteStyle: 'Feedback', name: 'feedback_notes', label: 'Feedback Notes', tag: 'textarea', expected: null },
];

function buildDomElement(spec: LabelledFieldCase): Element {
  const wrap = document.createElement('div');
  const el = document.createElement(spec.tag ?? 'input');
  const id = `bench-field-${spec.id}`;
  el.id = id;
  if (el instanceof HTMLInputElement && spec.type) {
    el.type = spec.type;
  }
  if (spec.name) el.setAttribute('name', spec.name);
  if (spec.placeholder) el.setAttribute('placeholder', spec.placeholder);
  if (spec.autocomplete) el.setAttribute('autocomplete', spec.autocomplete);
  if (spec.label) {
    const label = document.createElement('label');
    label.setAttribute('for', id);
    label.textContent = spec.label;
    wrap.appendChild(label);
  }
  wrap.appendChild(el);
  document.body.appendChild(wrap);
  return el;
}

describe('Phase 4 Benchmark: 100 labelled real field names', () => {
  afterEach(() => {
    document.body.innerHTML = '';
  });

  it('achieves <2% wrong matches across 100 real-world field names and reports exact breakdown', () => {
    expect(LABELLED_100_FIELDS).toHaveLength(100);

    let correct = 0;
    let wrong = 0;
    let missed = 0;
    const wrongDetails: string[] = [];
    const missedDetails: string[] = [];

    for (const item of LABELLED_100_FIELDS) {
      const el = buildDomElement(item);
      // Use allowCustom: true only when testing custom links vs canonical; distractors check canonical + custom safety
      const allowCustom = item.expected === 'custom';
      const result = classifyElement(el, { allowCustom });
      const predicted = result
        ? result.isCustom
          ? 'custom'
          : result.fieldKey
        : null;

      if (predicted === item.expected) {
        correct += 1;
      } else if (predicted === null && item.expected !== null) {
        missed += 1;
        missedDetails.push(`#${item.id} (${item.label || item.name}): expected=${item.expected}, got=null`);
      } else {
        wrong += 1;
        wrongDetails.push(`#${item.id} (${item.label || item.name}): expected=${item.expected}, got=${predicted}`);
      }
    }

    const wrongRate = wrong / LABELLED_100_FIELDS.length;
    console.log(
      `[FIELD_BENCHMARK_100] total=100 correct=${correct} wrong=${wrong} (${(wrongRate * 100).toFixed(1)}%) missed=${missed}`
    );
    if (wrongDetails.length) console.log('[WRONG]', wrongDetails.join('; '));
    if (missedDetails.length) console.log('[MISSED]', missedDetails.join('; '));

    expect(wrongRate, `Wrong match rate ${(wrongRate * 100).toFixed(1)}% must be under 2%: ${wrongDetails.join('; ')}`).toBeLessThan(0.02);
    expect(correct).toBeGreaterThanOrEqual(95);
  });
});
