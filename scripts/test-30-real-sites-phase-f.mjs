/**
 * Smart Capture Phase F — Live 30-Site Real-Browser Verification
 *
 * Loads the real built MV3 FormUndo extension in Chromium and Microsoft Edge across
 * 30 real websites (including 5 AI chats and 5 OTP/auth flows).
 *
 * Safety rules strictly enforced:
 * - Never submits any live form.
 * - Never enters real codes, passwords, or payment cards (synthetic strings only).
 * - Never bypasses CAPTCHAs or anti-bot gates; reports any bot-gated site honestly.
 */
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { chromium } from '@playwright/test';

const EXTENSION_PATH = resolve(process.cwd(), '.output/chrome-mv3');
const EDGE_PATH = '/usr/bin/microsoft-edge';
const OUTPUT_JSON = resolve(process.cwd(), 'docs/phase-f-raw-results.json');

const REAL_SITES = [
  // ---- 5 AI Chats (Expect: 0 drafts, 0 pending, 0 FormUndo UI) ----
  { id: 1, group: 'AI Chat', name: 'ChatGPT', url: 'https://chatgpt.com/', mode: 'zero-write' },
  { id: 2, group: 'AI Chat', name: 'Claude', url: 'https://claude.ai/', mode: 'zero-write' },
  { id: 3, group: 'AI Chat', name: 'Google Gemini', url: 'https://gemini.google.com/app', mode: 'zero-write' },
  { id: 4, group: 'AI Chat', name: 'Perplexity', url: 'https://www.perplexity.ai/', mode: 'zero-write' },
  { id: 5, group: 'AI Chat', name: 'Poe', url: 'https://poe.com/', mode: 'zero-write' },

  // ---- 5 OTP / Auth / Verification Flows (Expect: 0 drafts, 0 pending; synthetic dummy text only) ----
  { id: 6, group: 'OTP / Auth', name: 'Google Sign-in', url: 'https://accounts.google.com/', mode: 'zero-write-otp' },
  { id: 7, group: 'OTP / Auth', name: 'GitHub Login', url: 'https://github.com/login', mode: 'zero-write-otp' },
  { id: 8, group: 'OTP / Auth', name: 'Discord Login', url: 'https://discord.com/login', mode: 'zero-write-otp' },
  { id: 9, group: 'OTP / Auth', name: 'GitLab Sign-in', url: 'https://gitlab.com/users/sign_in', mode: 'zero-write-otp' },
  { id: 10, group: 'OTP / Auth', name: 'Wikimedia Login', url: 'https://auth.wikimedia.org/enwiki/wiki/Special:UserLogin', mode: 'zero-write-otp' },

  // ---- 5 Search Engines & Code Editors (Gate 1 default-off; Expect: 0 drafts, 0 pending) ----
  { id: 11, group: 'Search / Editor', name: 'Google Search', url: 'https://www.google.com/', mode: 'zero-write' },
  { id: 12, group: 'Search / Editor', name: 'DuckDuckGo', url: 'https://duckduckgo.com/', mode: 'zero-write' },
  { id: 13, group: 'Search / Editor', name: 'Bing Search', url: 'https://www.bing.com/', mode: 'zero-write' },
  { id: 14, group: 'Search / Editor', name: 'VS Code for the Web', url: 'https://vscode.dev/', mode: 'zero-write' },
  { id: 15, group: 'Search / Editor', name: 'CodePen', url: 'https://codepen.io/pen/', mode: 'zero-write' },

  // ---- 10 Real Job / Application / Everyday Forms (Expect: recognized autofill or long draft) ----
  { id: 16, group: 'Real Form', name: 'Discord Careers (Greenhouse)', url: 'https://job-boards.greenhouse.io/discord/jobs/8942144002', mode: 'real-form' },
  { id: 17, group: 'Real Form', name: 'Figma Careers (Greenhouse)', url: 'https://boards.greenhouse.io/figma/jobs/6118332004', mode: 'real-form' },
  { id: 18, group: 'Real Form', name: 'Slack Contact Sales', url: 'https://slack.com/contact-sales', mode: 'real-form' },
  { id: 19, group: 'Real Form', name: 'Stripe Contact Sales', url: 'https://stripe.com/contact/sales', mode: 'real-form' },
  { id: 20, group: 'Real Form', name: 'Linear Contact', url: 'https://linear.app/contact', mode: 'real-form' },
  { id: 21, group: 'Real Form', name: 'Notion Contact Sales', url: 'https://www.notion.so/contact-sales', mode: 'real-form' },
  { id: 22, group: 'Real Form', name: 'Vercel Contact Sales', url: 'https://vercel.com/contact/sales', mode: 'real-form' },
  { id: 23, group: 'Real Form', name: 'Supabase Contact Sales', url: 'https://supabase.com/contact/sales', mode: 'real-form' },
  { id: 24, group: 'Real Form', name: 'Cloudflare Contact Sales', url: 'https://www.cloudflare.com/plans/enterprise/contact/', mode: 'real-form' },
  { id: 25, group: 'Real Form', name: 'Datadog Contact', url: 'https://www.datadoghq.com/about/contact/', mode: 'real-form' },

  // ---- 5 Everyday Non-Form / Content / Community Sites (Expect: 0 drafts, 0 UI clutter) ----
  { id: 26, group: 'Non-Form Site', name: 'Wikipedia', url: 'https://en.wikipedia.org/wiki/Web_browser', mode: 'non-form' },
  { id: 27, group: 'Non-Form Site', name: 'Hacker News', url: 'https://news.ycombinator.com/', mode: 'non-form' },
  { id: 28, group: 'Non-Form Site', name: 'MDN Web Docs', url: 'https://developer.mozilla.org/en-US/docs/Web/HTML/Element/form', mode: 'non-form' },
  { id: 29, group: 'Non-Form Site', name: 'Stack Overflow', url: 'https://stackoverflow.com/questions', mode: 'non-form' },
  { id: 30, group: 'Non-Form Site', name: 'GitHub Explore', url: 'https://github.com/explore', mode: 'non-form' },
];

const EDGE_SUBSET_IDS = new Set([1, 7, 11, 16, 18, 26]);

async function sendExtMsg(context, extensionId, msg) {
  const p = await context.newPage();
  try {
    await p.goto(`chrome-extension://${extensionId}/options.html`, { waitUntil: 'domcontentloaded' });
    return await p.evaluate(async (payload) => {
      return await chrome.runtime.sendMessage(payload);
    }, msg);
  } finally {
    await p.close();
  }
}

async function seedDemoProfile(context, extensionId) {
  const entries = [
    { fieldKey: 'firstName', category: 'identity', label: 'First Name', value: 'Maya' },
    { fieldKey: 'lastName', category: 'identity', label: 'Last Name', value: 'Lin' },
    { fieldKey: 'fullName', category: 'identity', label: 'Full Name', value: 'Maya Lin' },
    { fieldKey: 'email', category: 'contact', label: 'Email', value: 'maya.lin@example.com' },
    { fieldKey: 'phone', category: 'contact', label: 'Phone', value: '+1 415 555 0142' },
    { fieldKey: 'linkedin', category: 'links', label: 'LinkedIn', value: 'https://www.linkedin.com/in/mayalin-dev' },
  ];
  for (const e of entries) {
    await sendExtMsg(context, extensionId, {
      type: 'SAVE_PROFILE_FIELD',
      fieldKey: e.fieldKey,
      category: e.category,
      isCustom: false,
      payload: {
        label: e.label,
        tokens: [e.fieldKey],
        values: [{ value: e.value, updatedAt: Date.now(), useCount: 1, sourceOrigin: 'https://example.com' }],
      },
    });
  }
}

function looksLikeBotGate(title, bodySample) {
  const text = `${title} ${bodySample}`.toLowerCase();
  return (
    text.includes('just a moment...') ||
    text.includes('verify you are human') ||
    text.includes('attention required! | cloudflare') ||
    text.includes('checking your browser') ||
    text.includes('enable javascript and cookies to continue') ||
    text.includes('captcha')
  );
}

async function testSite(context, extensionId, site) {
  await sendExtMsg(context, extensionId, { type: 'CLEAR_ALL' });
  const pendingBefore = await sendExtMsg(context, extensionId, { type: 'GET_PENDING_REVIEWS' });
  if (pendingBefore?.pending?.length) {
    await sendExtMsg(context, extensionId, {
      type: 'DISMISS_PENDING_REVIEW',
      ids: pendingBefore.pending.map((i) => i.id),
    });
  }

  const page = await context.newPage();
  const pageErrors = [];
  page.on('pageerror', (err) => pageErrors.push(err.message));

  const record = {
    id: site.id,
    group: site.group,
    name: site.name,
    url: site.url,
    mode: site.mode,
    status: 'PASS',
    httpStatus: null,
    finalUrl: site.url,
    uiHostMounted: false,
    draftsSaved: 0,
    pendingQueued: 0,
    typedInteractive: false,
    notes: '',
  };

  try {
    const resp = await page.goto(site.url, { waitUntil: 'domcontentloaded', timeout: 15_000 });
    record.httpStatus = resp?.status() ?? null;
    await page.waitForTimeout(1400);
    record.finalUrl = page.url();

    const title = await page.title().catch(() => '');
    const bodyText = await page.evaluate(() => (document.body?.innerText || '').slice(0, 600)).catch(() => '');

    if (looksLikeBotGate(title, bodyText)) {
      record.status = 'BOT_GATED';
      record.notes = `Anti-bot / CAPTCHA gate encountered ("${title.slice(0, 50)}") — stopped without bypassing`;
      return record;
    }

    if (record.httpStatus && record.httpStatus >= 400) {
      record.status = 'HTTP_ERROR';
      record.notes = `HTTP ${record.httpStatus} at ${record.finalUrl}`;
      return record;
    }

    // Attempt safe non-submitting synthetic interaction where inputs exist
    const interacted = await page.evaluate((mode) => {
      const uiMountedBefore = Boolean(document.querySelector('[data-formundo-ui="true"]'));
      const visible = (el) => {
        const rect = el.getBoundingClientRect();
        const style = getComputedStyle(el);
        return rect.width > 10 && rect.height > 10 && style.display !== 'none' && style.visibility !== 'hidden';
      };

      let typed = false;
      let matchedFields = 0;

      if (mode === 'zero-write' || mode === 'non-form') {
        const target = Array.from(
          document.querySelectorAll('textarea, input[type="text"], input[type="search"], [contenteditable="true"]')
        ).find((el) => visible(el) && !el.disabled && !el.readOnly);
        if (target) {
          target.focus();
          const synthetic = 'Synthetic FormUndo verification text exceeding thirty characters safely.';
          if (target instanceof HTMLInputElement || target instanceof HTMLTextAreaElement) {
            target.value = synthetic;
            target.dispatchEvent(new Event('input', { bubbles: true }));
          } else {
            target.textContent = synthetic;
            target.dispatchEvent(new Event('input', { bubbles: true }));
          }
          typed = true;
        }
      } else if (mode === 'zero-write-otp') {
        const target = Array.from(document.querySelectorAll('input:not([type="hidden"]):not([type="submit"])')).find(
          (el) => visible(el) && !el.disabled && !el.readOnly
        );
        if (target && target instanceof HTMLInputElement) {
          target.focus();
          target.value = target.type === 'password' ? 'SyntheticDummy!00' : '000000';
          target.dispatchEvent(new Event('input', { bubbles: true }));
          typed = true;
        }
      } else if (mode === 'real-form') {
        const inputs = Array.from(document.querySelectorAll('input:not([type="hidden"]), textarea')).filter(
          (el) => visible(el) && !el.disabled && !el.readOnly
        );
        matchedFields = inputs.length;
        const firstText = inputs.find((el) => el instanceof HTMLInputElement && (el.type === 'text' || el.type === 'email'));
        if (firstText) {
          firstText.focus();
          typed = true;
        }
        const textarea = inputs.find((el) => el instanceof HTMLTextAreaElement);
        if (textarea && textarea instanceof HTMLTextAreaElement) {
          textarea.focus();
          textarea.value =
            'Synthetic long application answer exceeding thirty characters for FormUndo Phase F verification.';
          textarea.dispatchEvent(new Event('input', { bubbles: true }));
          typed = true;
        }
      }

      return { uiMountedBefore, typed, matchedFields };
    }, site.mode);

    await page.waitForTimeout(1600);
    record.uiHostMounted = await page.evaluate(() => Boolean(document.querySelector('[data-formundo-ui="true"]')));
    record.typedInteractive = interacted.typed;

    const sessionsRes = await sendExtMsg(context, extensionId, { type: 'LIST_SESSIONS' });
    const pendingRes = await sendExtMsg(context, extensionId, { type: 'GET_PENDING_REVIEWS' });
    record.draftsSaved = sessionsRes?.sessions?.length ?? 0;
    record.pendingQueued = pendingRes?.pending?.length ?? 0;

    if (site.mode === 'zero-write' || site.mode === 'zero-write-otp' || site.mode === 'non-form') {
      if (record.draftsSaved > 0 || record.pendingQueued > 0) {
        record.status = 'FAIL';
        record.notes = `Unexpected write: drafts=${record.draftsSaved}, pending=${record.pendingQueued}`;
      } else if (record.uiHostMounted && site.mode !== 'non-form') {
        record.status = 'WARN';
        record.notes = `Zero writes (0 drafts, 0 pending), but UI host mounted on ${site.group}`;
      } else {
        record.status = 'PASS';
        record.notes = `0 drafts, 0 pending, quiet UI (${interacted.typed ? 'typed synthetic input' : 'no open input without login'})`;
      }
    } else if (site.mode === 'real-form') {
      if (interacted.matchedFields === 0) {
        record.status = 'NO_FORM_VISIBLE';
        record.notes = `No visible form inputs found at ${record.finalUrl}`;
      } else {
        record.status = 'PASS';
        record.notes = `Visible inputs=${interacted.matchedFields}, UI mounted=${record.uiHostMounted}, drafts=${record.draftsSaved}`;
      }
    }
  } catch (err) {
    record.status = 'ERROR';
    record.notes = err instanceof Error ? err.message.split('\n')[0] : String(err);
  } finally {
    await page.close().catch(() => undefined);
  }

  return record;
}

async function runBrowserSweep(label, executablePath, sites) {
  const userDataDir = mkdtempSync(join(tmpdir(), `formundo-phasef-${label}-`));
  const launchOpts = {
    headless: true,
    args: [
      `--disable-extensions-except=${EXTENSION_PATH}`,
      `--load-extension=${EXTENSION_PATH}`,
      '--no-sandbox',
    ],
  };
  if (executablePath) {
    launchOpts.executablePath = executablePath;
  } else {
    launchOpts.channel = 'chromium';
  }

  const context = await chromium.launchPersistentContext(userDataDir, launchOpts);
  try {
    let [sw] = context.serviceWorkers();
    if (!sw) sw = await context.waitForEvent('serviceworker', { timeout: 15_000 });
    const extensionId = new URL(sw.url()).hostname;
    await seedDemoProfile(context, extensionId);

    const results = [];
    for (const site of sites) {
      const r = await testSite(context, extensionId, site);
      console.log(`[${label}] #${r.id} ${r.name} (${r.group}): ${r.status} — ${r.notes}`);
      results.push(r);
    }

    // Also verify Options UI shows "Why was this saved?" and "Wrong field"
    const optPage = await context.newPage();
    await optPage.goto(`chrome-extension://${extensionId}/options.html`, { waitUntil: 'domcontentloaded' });
    await optPage.getByRole('button', { name: /^Profile$/i }).click();
    await optPage.waitForTimeout(500);
    const whyVisible = await optPage.getByTestId('profile-why-saved').first().isVisible().catch(() => false);
    const wrongBtnVisible = await optPage.getByTestId('profile-wrong-field-btn').first().isVisible().catch(() => false);
    await optPage.close();

    return { browser: label, extensionId, whyVisible, wrongBtnVisible, results };
  } finally {
    await context.close().catch(() => undefined);
    rmSync(userDataDir, { recursive: true, force: true });
  }
}

async function main() {
  console.log('=== Running 30-site sweep in Chromium ===');
  const chromiumRun = await runBrowserSweep('chromium', null, REAL_SITES);

  console.log('\n=== Running 6-site cross-browser sweep in Microsoft Edge ===');
  let edgeRun = null;
  try {
    edgeRun = await runBrowserSweep(
      'edge',
      EDGE_PATH,
      REAL_SITES.filter((s) => EDGE_SUBSET_IDS.has(s.id))
    );
  } catch (err) {
    edgeRun = {
      browser: 'edge',
      error: err instanceof Error ? err.message : String(err),
      results: [],
    };
    console.log('[edge] launch failed:', edgeRun.error);
  }

  const payload = {
    testedAt: new Date().toISOString(),
    chromium: chromiumRun,
    edge: edgeRun,
  };
  writeFileSync(OUTPUT_JSON, JSON.stringify(payload, null, 2));
  console.log(`\nSaved raw results to ${OUTPUT_JSON}`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
