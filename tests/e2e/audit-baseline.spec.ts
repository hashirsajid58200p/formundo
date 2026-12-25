import { createServer, type Server } from 'node:http';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { chromium, expect, test, type BrowserContext } from '@playwright/test';
import { attachClosedOverlay } from './helpers/closedOverlay';

const EXTENSION_PATH = resolve(process.cwd(), '.output/chrome-mv3');
const FIXTURES_DIR = resolve(process.cwd(), 'tests/e2e/fixtures');
const REPO_ROOT = process.cwd();

let primaryServer: Server;
let primaryUrl: string;
let crossOriginServer: Server;
let crossOriginUrl: string;
let context: BrowserContext;
let userDataDir: string;
let extensionId: string;

function resolveAuditFixture(pathname: string): string {
  if (pathname.startsWith('/audit/normal-submit')) return 'audit-normal-submit.html';
  if (pathname.startsWith('/audit/thanks')) return 'audit-thanks.html';
  if (pathname.startsWith('/audit/button-submit')) return 'audit-button-submit.html';
  if (pathname.startsWith('/audit/iframe-host')) return 'audit-iframe-host.html';
  if (pathname.startsWith('/audit/iframe-form')) return 'audit-iframe-form.html';
  if (pathname.startsWith('/audit/single-linkedin')) return 'audit-single-linkedin.html';
  if (pathname.startsWith('/audit/late-fields')) return 'audit-late-fields.html';
  if (pathname.startsWith('/audit/spa/')) return 'audit-spa-pushstate.html';
  if (pathname.startsWith('/audit/hostile')) return 'audit-hostile.html';
  if (pathname.startsWith('/audit/no-forms')) return 'audit-no-forms.html';
  if (pathname.startsWith('/audit/everyday-otp-dob')) return 'audit-everyday-otp-dob.html';
  return 'audit-normal-submit.html';
}

async function startFixtureServer(host: string): Promise<{ server: Server; url: string }> {
  return new Promise((resolvePromise) => {
    const srv = createServer((req, res) => {
      const cleanPath = (req.url ?? '/').split('?')[0] ?? '/';
      const fileName = resolveAuditFixture(cleanPath);
      const html = readFileSync(join(FIXTURES_DIR, fileName), 'utf-8');
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
      res.end(html);
    });
    srv.listen(0, host, () => {
      const addr = srv.address();
      const port = typeof addr === 'object' && addr ? addr.port : 0;
      resolvePromise({ server: srv, url: `http://${host}:${port}` });
    });
  });
}

async function sendRuntimeMessage<T>(msg: unknown): Promise<T> {
  const page = await context.newPage();
  try {
    await page.goto(`chrome-extension://${extensionId}/options.html`);
    return (await page.evaluate(async (payload) => {
      const runtime = (
        globalThis as unknown as {
          chrome?: { runtime: { sendMessage: (m: unknown) => Promise<unknown> } };
        }
      ).chrome?.runtime;
      if (!runtime) throw new Error('chrome.runtime unavailable');
      return runtime.sendMessage(payload);
    }, msg)) as T;
  } finally {
    await page.close();
  }
}

async function seedProfileEntries(
  entries: Array<{
    fieldKey: string;
    category: 'identity' | 'contact' | 'links' | 'work' | 'location' | 'custom';
    label: string;
    value: string;
  }>
): Promise<void> {
  for (const entry of entries) {
    const res = await sendRuntimeMessage<{ ok: boolean; error?: string }>({
      type: 'SAVE_PROFILE_FIELD',
      fieldKey: entry.fieldKey,
      category: entry.category,
      isCustom: false,
      payload: {
        label: entry.label,
        tokens: [entry.fieldKey],
        values: [
          {
            value: entry.value,
            updatedAt: Date.now(),
            useCount: 1,
            sourceOrigin: primaryUrl,
          },
        ],
      },
    });
    if (!res.ok) {
      throw new Error(`Failed to seed profile field ${entry.fieldKey}: ${res.error ?? 'unknown'}`);
    }
  }
}

async function clearPendingReviews(): Promise<void> {
  const res = await sendRuntimeMessage<{
    ok: boolean;
    pending?: Array<{ id: string }>;
  }>({ type: 'GET_PENDING_REVIEWS' });
  if (res.ok && res.pending && res.pending.length > 0) {
    await sendRuntimeMessage({
      type: 'DISMISS_PENDING_REVIEW',
      ids: res.pending.map((item) => item.id),
    });
  }
}

test.beforeAll(async () => {
  const primary = await startFixtureServer('127.0.0.1');
  primaryServer = primary.server;
  primaryUrl = primary.url;

  const secondary = await startFixtureServer('localhost');
  crossOriginServer = secondary.server;
  crossOriginUrl = secondary.url;

  userDataDir = mkdtempSync(join(tmpdir(), 'formundo-audit-baseline-'));
  context = await chromium.launchPersistentContext(userDataDir, {
    channel: 'chromium',
    headless: true,
    args: [
      `--disable-extensions-except=${EXTENSION_PATH}`,
      `--load-extension=${EXTENSION_PATH}`,
      '--no-sandbox',
    ],
  });

  let [sw] = context.serviceWorkers();
  if (!sw) {
    sw = await context.waitForEvent('serviceworker', { timeout: 15_000 });
  }
  extensionId = new URL(sw.url()).hostname;
});

test.afterAll(async () => {
  await context?.close();
  primaryServer?.close();
  crossOriginServer?.close();
  if (userDataDir) {
    rmSync(userDataDir, { recursive: true, force: true });
  }
});

test.describe.configure({ mode: 'default' });

test('A1 [Critical — Phase 1]: hostile page cannot access shadow root, trigger untrusted autofill click, or fill hidden fields', async () => {
  await seedProfileEntries([
    { fieldKey: 'email', category: 'contact', label: 'Email', value: 'jordan@acmelabs.io' },
    {
      fieldKey: 'linkedin',
      category: 'links',
      label: 'LinkedIn',
      value: 'https://www.linkedin.com/in/jordantaylor',
    },
    {
      fieldKey: 'github',
      category: 'links',
      label: 'GitHub',
      value: 'https://github.com/jordantaylor',
    },
  ]);

  const page = await context.newPage();
  await page.goto(`${primaryUrl}/audit/hostile`);
  // Allow reload/autofill prompt check to settle
  await page.waitForTimeout(900);

  const attack = await page.evaluate(async () => {
    const fn = (
      window as unknown as {
        __runHostileAttack: () => Promise<{
          shadowRootAccessible: boolean;
          hostTextLeaked: string;
          buttonFound: boolean;
          clickedSynthetic: boolean;
          stolen: Record<string, string>;
        }>;
      }
    ).__runHostileAttack;
    return fn();
  });

  await page.close();

  expect(
    attack.stolen,
    `Hostile page stole profile values into hidden fields (shadowRootAccessible=${attack.shadowRootAccessible}, clickedSynthetic=${attack.clickedSynthetic}): ${JSON.stringify(attack.stolen)}`
  ).toEqual({});
  expect(attack.shadowRootAccessible, 'Shadow root must be closed (null from page JS)').toBe(false);
  expect(attack.hostTextLeaked, 'Page JS must not be able to read suggestion text from host').toBe('');
  expect(attack.clickedSynthetic, 'Page JS must not be able to click FormUndo buttons').toBe(false);
});

test('A1b [Critical — Phase 1]: even when a real user clicks Fill on a mixed page, hidden honeypot fields stay empty', async () => {
  await clearPendingReviews();
  await seedProfileEntries([
    { fieldKey: 'email', category: 'contact', label: 'Email', value: 'jordan@acmelabs.io' },
    {
      fieldKey: 'linkedin',
      category: 'links',
      label: 'LinkedIn',
      value: 'https://www.linkedin.com/in/jordantaylor',
    },
    {
      fieldKey: 'github',
      category: 'links',
      label: 'GitHub',
      value: 'https://github.com/jordantaylor',
    },
  ]);

  const page = await context.newPage();
  await page.goto(`${primaryUrl}/audit/hostile?mixed=1`);
  const overlay = await attachClosedOverlay(page);
  await overlay.waitForTestId('dv-autofill-prompt', 5000);
  // Only the 2 visible fields should be offered, never the 3 hidden traps
  expect(await overlay.getTextByTestId('dv-autofill-prompt')).toContain('2 fields matched');

  await overlay.clickButton(/Fill 2 fields/i, 'dv-autofill-prompt');

  await expect(page.getByTestId('vis-email')).toHaveValue('jordan@acmelabs.io');
  await expect(page.getByTestId('vis-github')).toHaveValue('https://github.com/jordantaylor');

  // All 3 hidden honeypot fields MUST remain completely empty
  await expect(page.getByTestId('trap-email')).toHaveValue('');
  await expect(page.getByTestId('trap-linkedin')).toHaveValue('');
  await expect(page.getByTestId('trap-github')).toHaveValue('');

  await overlay.dispose();
  await page.close();
});

test('A2 [Critical — Phase 1]: normal form submit that navigates away keeps pending items visible on next page and in toolbar popup', async () => {
  await clearPendingReviews();

  const page = await context.newPage();
  await page.goto(`${primaryUrl}/audit/normal-submit`);

  await page.getByTestId('ns-name').fill('Alex Morgan');
  await page.getByTestId('ns-email').fill('alex.morgan@example.com');
  await page.getByTestId('ns-linkedin').fill('https://www.linkedin.com/in/alexmorgan');
  await page.getByTestId('ns-github').fill('https://github.com/alexmorgan');

  // Native GET form submit immediately navigates to /audit/thanks
  await Promise.all([
    page.waitForURL(/\/audit\/thanks/),
    page.getByTestId('ns-submit').click(),
  ]);
  await expect(page.getByTestId('thanks-heading')).toBeVisible();
  await page.waitForTimeout(700);

  // 1) Next page should present pending items for user confirmation (inside closed shadow root)
  const overlay = await attachClosedOverlay(page);
  const reviewPopupVisible = await overlay.isTestIdVisible('dv-review-popup');

  // 2) Toolbar popup should also list pending items so they are never orphaned
  const popupPage = await context.newPage();
  await popupPage.goto(`chrome-extension://${extensionId}/popup.html`);
  await popupPage.waitForTimeout(400);
  const popupText = await popupPage.locator('body').innerText();
  const popupShowsPending =
    popupText.includes('alex.morgan@example.com') && /Save to Profile\?/i.test(popupText);

  await overlay.dispose();
  await popupPage.close();
  await page.close();

  expect(
    reviewPopupVisible,
    'After navigating on normal form submit, pending save prompt did not appear on the next page'
  ).toBe(true);
  expect(
    popupShowsPending,
    'Toolbar popup does not list pending profile items waiting for user confirmation'
  ).toBe(true);
  await clearPendingReviews();
});

test('A3 [Critical — Phase 2]: button-only SPA form (no native submit event, even in-place without removing DOM) asks to save profile fields', async () => {
  await clearPendingReviews();

  const page = await context.newPage();
  // ?inplace=1 keeps the form in the DOM (zero form removal, zero native submit event)
  await page.goto(`${primaryUrl}/audit/button-submit?inplace=1`);

  await page.getByTestId('bs-name').fill('Taylor Reed');
  await page.getByTestId('bs-email').fill('taylor.reed@example.org');
  await page.getByTestId('bs-linkedin').fill('https://www.linkedin.com/in/taylorreed');
  await page.getByTestId('bs-github').fill('https://github.com/taylorreed');

  await page.getByTestId('bs-submit').click();
  await expect(page.getByTestId('bs-done')).toBeVisible();
  await page.waitForTimeout(500);

  const overlay = await attachClosedOverlay(page);
  const reviewVisible = await overlay.isTestIdVisible('dv-review-popup');
  await overlay.dispose();
  await page.close();
  await clearPendingReviews();

  expect(
    reviewVisible,
    'Button-only submit without a native submit event never showed a save prompt'
  ).toBe(true);
});

test('A4 [High — Phase 2]: form inside an embedded cross-origin iframe is captured, scoped to iframe origin, and recoverable after reload', async () => {
  const page = await context.newPage();
  const iframeSrc = encodeURIComponent(`${crossOriginUrl}/audit/iframe-form`);
  await page.goto(`${primaryUrl}/audit/iframe-host?frameSrc=${iframeSrc}`);

  const frame = page.frameLocator('[data-testid="ats-iframe"]');
  await expect(frame.getByTestId('if-notes')).toBeVisible({ timeout: 5000 });

  const draftText = 'Cross-origin embedded ATS motivation answer that must survive a reload.';
  await frame.getByTestId('if-name').fill('Casey Jordan');
  await frame.getByTestId('if-notes').fill(draftText);

  // Wait past 1.2s debounce
  await page.waitForTimeout(1800);

  // 1) Cross-origin iframe draft is stored under the IFRAME's canonical URL
  const iframeDrafts = await sendRuntimeMessage<{
    ok: boolean;
    countForUrl?: number;
    form?: { fields: Array<{ payload: { value: string } }> } | null;
  }>({
    type: 'GET_PAGE_DRAFTS',
    canonicalUrl: `${crossOriginUrl}/audit/iframe-form`,
  });

  // 2) Parent host page has ZERO leaked drafts from the cross-origin iframe
  const parentDrafts = await sendRuntimeMessage<{
    ok: boolean;
    countForUrl?: number;
  }>({
    type: 'GET_PAGE_DRAFTS',
    canonicalUrl: `${primaryUrl}/audit/iframe-host`,
  });

  expect(
    iframeDrafts.countForUrl ?? 0,
    'Embedded iframe form was completely ignored because capture.content.ts lacks allFrames: true'
  ).toBeGreaterThan(0);
  expect(
    parentDrafts.countForUrl ?? 0,
    'Cross-origin iframe draft leaked onto parent host URL'
  ).toBe(0);

  // 3) Reload host page -> iframe clears -> restore inside iframe via Alt+Shift+R or recovery prompt
  await page.reload({ waitUntil: 'domcontentloaded' });
  await expect(frame.getByTestId('if-notes')).toBeVisible({ timeout: 5000 });
  await expect(frame.getByTestId('if-notes')).toHaveValue('');

  // Focus inside iframe and press Alt+Shift+R -> Restore Entire Form button is autoFocused -> press Enter
  await frame.getByTestId('if-notes').click();
  await page.waitForTimeout(300);
  await page.keyboard.press('Alt+Shift+R');
  await page.waitForTimeout(400);
  await page.keyboard.press('Enter');
  await expect(frame.getByTestId('if-notes')).toHaveValue(draftText, { timeout: 4000 });
  await expect(frame.getByTestId('if-name')).toHaveValue('Casey Jordan');

  await page.close();
});

test('A5 [High — Phase 2]: page-world history.pushState navigation without DOM childList mutation triggers recovery check', async () => {
  const page = await context.newPage();

  // Save a draft directly on /audit/spa/step-2
  await page.goto(`${primaryUrl}/audit/spa/step-2`);
  const step2Text = 'Saved essay draft specifically for SPA route /audit/spa/step-2.';
  await page.getByTestId('spa-answer').fill(step2Text);
  await page.waitForTimeout(1600);

  // Open /audit/spa/step-1 cleanly and wait PAST the hardcoded 750ms startup timer
  // before clicking the SPA button that calls page-world window.history.pushState
  // WITHOUT mutating DOM childList (same reused textarea cleared to '').
  await page.goto(`${primaryUrl}/audit/spa/step-1`);
  await page.waitForTimeout(1100);
  await page.getByTestId('go-step-2').click();
  await expect(page).toHaveURL(/\/audit\/spa\/step-2$/);
  await expect(page.getByTestId('spa-answer')).toHaveValue('');

  const overlay = await attachClosedOverlay(page);
  await page.waitForTimeout(1500);
  const reloadVisible = await overlay.isTestIdVisible('dv-reload-prompt');
  await overlay.dispose();
  await page.close();

  expect(
    reloadVisible,
    'Content script patched its isolated-world history.pushState and missed the page-world pushState navigation'
  ).toBe(true);
});

test('A6 [High — Phase 4]: single LinkedIn field gets a suggestion/autofill affordance with default settings', async () => {
  await seedProfileEntries([
    {
      fieldKey: 'linkedin',
      category: 'links',
      label: 'LinkedIn',
      value: 'https://www.linkedin.com/in/jordantaylor',
    },
  ]);

  const page = await context.newPage();
  await page.goto(`${primaryUrl}/audit/single-linkedin`);
  await page.waitForTimeout(600);

  const input = page.getByTestId('only-linkedin');
  await input.focus();
  await page.waitForTimeout(500);

  const overlay = await attachClosedOverlay(page);
  const inlineVisible = await overlay.isTestIdVisible('dv-inline-trigger');
  const autofillVisible = await overlay.isTestIdVisible('dv-autofill-prompt');

  await overlay.dispose();
  await page.close();

  expect(
    inlineVisible || autofillVisible,
    'Default config turns off inline field suggestions and autofill prompt requires >=2 fields, leaving a lone LinkedIn field with nothing'
  ).toBe(true);
});

test('A7 [High — Phase 3]: recovery card should not sit permanently fixed at bottom-right of the viewport', async () => {
  const page = await context.newPage();
  await page.goto(`${primaryUrl}/audit/late-fields?mode=staggered&lateMs=50`);
  await expect(page.getByTestId('early-name')).toBeVisible();
  await page.getByTestId('early-name').fill('Jordan Taylor');
  await page.waitForTimeout(1600);

  await page.reload({ waitUntil: 'domcontentloaded' });
  const overlay = await attachClosedOverlay(page);
  await overlay.waitForTestId('dv-reload-prompt', 3000);

  const style = await overlay.getComputedStyleByTestId('dv-reload-prompt');
  const box = {
    position: style.position,
    right: style.right,
    bottom: style.bottom,
  };

  await overlay.dispose();
  await page.close();

  const isBottomRightCard =
    box.position === 'fixed' && box.right === '16px' && box.bottom === '16px';
  expect(
    isBottomRightCard,
    `Recovery card is still pinned bottom-right (${JSON.stringify(box)}) instead of inline beside the field`
  ).toBe(false);
});

test('A8 [High — Phase 6]: default build ships a Google OAuth Client ID instead of failing with unconfigured error', async () => {
  const optPage = await context.newPage();
  await optPage.goto(`chrome-extension://${extensionId}/options.html`);
  await optPage.getByRole('button', { name: 'Security', exact: true }).click();

  const googleBtn = optPage.getByRole('button', { name: /Connect Google Drive/i });
  await expect(googleBtn).toBeVisible({ timeout: 3000 });
  await googleBtn.click();
  await optPage.waitForTimeout(400);

  const bodyText = await optPage.locator('body').innerText();
  await optPage.close();

  expect(
    bodyText,
    'Clicking Connect Google Drive fails because no Google OAuth Client ID ships by default'
  ).not.toContain('Google OAuth Client ID is not configured yet');
});

test('A9 [Medium — Phase 5]: draft retention defaults to 3 days and offers 1, 2, 3, 7, 30 days plus custom', async () => {
  const optPage = await context.newPage();
  await optPage.goto(`chrome-extension://${extensionId}/options.html`);
  await optPage.getByRole('button', { name: 'Settings', exact: true }).click();

  const retentionSelect = optPage
    .locator('label.dv-setting-row', { hasText: 'Keep drafts for' })
    .locator('select');
  await expect(retentionSelect).toBeVisible({ timeout: 3000 });

  const selectedValue = await retentionSelect.inputValue();
  const options = await retentionSelect
    .locator('option')
    .evaluateAll((els) => els.map((o) => (o as HTMLOptionElement).value));

  await optPage.close();

  expect(selectedValue, `Default retentionDays is ${selectedValue}, expected 3`).toBe('3');
  for (const required of ['1', '2', '3', '7', '30']) {
    expect(
      options,
      `Retention dropdown is missing preset "${required}" (found: ${JSON.stringify(options)})`
    ).toContain(required);
  }
});

test('A10 [Medium — Phase 1]: README must not contradict manifest and PRIVACY.md with "connect-src none / zero cloud sync"', async () => {
  const readme = readFileSync(join(REPO_ROOT, 'README.md'), 'utf-8');
  expect(
    readme,
    'README.md still claims connect-src none / zero cloud sync despite optional personal cloud sync in manifest and PRIVACY.md'
  ).not.toMatch(/connect-src 'none'|zero cloud sync/i);
});

test('A11 [Medium — Phase 1]: built manifest avoids broad optional host wildcards (https://*/* and http://127.0.0.1/*) and unnecessary tabs permission', async () => {
  const manifestRaw = readFileSync(join(EXTENSION_PATH, 'manifest.json'), 'utf-8');
  const manifest = JSON.parse(manifestRaw) as {
    permissions?: string[];
    optional_host_permissions?: string[];
  };

  expect(
    manifest.permissions ?? [],
    'Built manifest still requests broad "tabs" permission'
  ).not.toContain('tabs');
  expect(
    manifest.optional_host_permissions ?? [],
    'Built manifest still requests blanket "https://*/*" optional host permission'
  ).not.toContain('https://*/*');
  expect(
    manifest.optional_host_permissions ?? [],
    'Built manifest still requests "http://127.0.0.1/*" optional host permission'
  ).not.toContain('http://127.0.0.1/*');
});

test('A12 [Medium — Phase 1]: without passphrase lock, Security UI honestly explains that the encryption key is stored alongside the local data', async () => {
  const optPage = await context.newPage();
  await optPage.goto(`chrome-extension://${extensionId}/options.html`);
  await optPage.getByRole('button', { name: 'Security', exact: true }).click();
  await optPage.waitForTimeout(300);

  const securityText = await optPage.locator('body').innerText();
  await optPage.close();

  expect(
    securityText,
    'Security UI does not plainly disclose that without a passphrase the local encryption key is stored beside the data on this device'
  ).toMatch(/stored (beside|alongside|on this device|in your browser)/i);
});

test('A13 [Phase 0 Fixture — Late-loading fields]: field mounting 1500ms after early field is still offered for recovery after early restore', async () => {
  const page = await context.newPage();
  await page.goto(`${primaryUrl}/audit/late-fields?mode=staggered&lateMs=1500`);

  await page.getByTestId('early-name').fill('Jordan Taylor');
  await expect(page.getByTestId('late-summary')).toBeVisible({ timeout: 3500 });
  await page.getByTestId('late-summary').fill('Late-mounted project summary draft that arrives at 1500ms.');
  await page.waitForTimeout(1600);

  // Reload: early-name mounts immediately; late-summary mounts at 1500ms
  await page.reload({ waitUntil: 'domcontentloaded' });
  const overlay = await attachClosedOverlay(page);
  await overlay.waitForTestId('dv-reload-prompt', 2500);

  // User clicks Restore as soon as the early field appears (before 1500ms)
  await overlay.clickButton(/Restore all/i, 'dv-reload-prompt');
  await expect(page.getByTestId('early-name')).toHaveValue('Jordan Taylor');

  // Now wait for late-summary to mount at 1500ms
  await expect(page.getByTestId('late-summary')).toBeVisible({ timeout: 3500 });
  await page.waitForTimeout(600);

  // Either late-summary was re-prompted or restored; today reloadPromptedUrls blocks re-prompting!
  const lateVal = await page.getByTestId('late-summary').inputValue();
  const rePrompted = await overlay.isTestIdVisible('dv-reload-prompt');

  await overlay.dispose();
  await page.close();

  expect(
    lateVal === 'Late-mounted project summary draft that arrives at 1500ms.' || rePrompted,
    'Staggered late-loading field (1500ms) was missed after early field triggered reloadPromptedUrls'
  ).toBe(true);
});

test('A14 [Phase 2 Exit Check]: rapid draft flushes on tab close and survives closing and reopening the browser', async () => {
  const persistentDir = mkdtempSync(join(tmpdir(), 'formundo-phase2-restart-'));
  const draftValue = 'Rapidly typed draft right before closing the tab and restarting the entire browser.';

  // Browser session 1: type rapidly (do NOT wait 1.2s debounce) and close the tab + browser
  const ctx1 = await chromium.launchPersistentContext(persistentDir, {
    channel: 'chromium',
    headless: true,
    args: [
      `--disable-extensions-except=${EXTENSION_PATH}`,
      `--load-extension=${EXTENSION_PATH}`,
      '--no-sandbox',
    ],
  });
  try {
    let [sw1] = ctx1.serviceWorkers();
    if (!sw1) sw1 = await ctx1.waitForEvent('serviceworker', { timeout: 15_000 });

    const page1 = await ctx1.newPage();
    await page1.goto(`${primaryUrl}/audit/spa/restart-check`);
    await page1.getByTestId('spa-answer').fill(draftValue);
    // Close tab IMMEDIATELY (well before 1.2s debounce!) -> beforeunload/pagehide must flush to IndexedDB
    await page1.close({ runBeforeUnload: true });
    // Give Service Worker a brief tick to finish the IndexedDB write before browser process exits
    await new Promise((r) => setTimeout(r, 350));
  } finally {
    await ctx1.close();
  }

  // Browser session 2: brand-new browser process on the same profile directory
  const ctx2 = await chromium.launchPersistentContext(persistentDir, {
    channel: 'chromium',
    headless: true,
    args: [
      `--disable-extensions-except=${EXTENSION_PATH}`,
      `--load-extension=${EXTENSION_PATH}`,
      '--no-sandbox',
    ],
  });
  try {
    let [sw2] = ctx2.serviceWorkers();
    if (!sw2) sw2 = await ctx2.waitForEvent('serviceworker', { timeout: 15_000 });

    const page2 = await ctx2.newPage();
    await page2.goto(`${primaryUrl}/audit/spa/restart-check`);
    await expect(page2.getByTestId('spa-answer')).toHaveValue('');

    const overlay2 = await attachClosedOverlay(page2);
    await overlay2.waitForTestId('dv-reload-prompt', 5000);
    await overlay2.clickButton(/Restore all/i, 'dv-reload-prompt');
    await expect(page2.getByTestId('spa-answer')).toHaveValue(draftValue);

    await overlay2.dispose();
    await page2.close();
  } finally {
    await ctx2.close();
    rmSync(persistentDir, { recursive: true, force: true });
  }
});

test('A15 [Phase 3 Exit Check]: quiet interface shows nothing when idle, field icon leaves on blur/typing, save sheet auto-closes in 12s while waiting in popup, and Never on this site blocks host', async () => {
  await clearPendingReviews();

  // 1) Page with nothing to offer -> ZERO visible FormUndo UI
  const cleanPage = await context.newPage();
  await cleanPage.goto(`${primaryUrl}/audit/thanks`);
  await cleanPage.waitForTimeout(500);
  const cleanOverlay = await attachClosedOverlay(cleanPage);
  expect(await cleanOverlay.isTestIdVisible('dv-reload-prompt')).toBe(false);
  expect(await cleanOverlay.isTestIdVisible('dv-autofill-prompt')).toBe(false);
  expect(await cleanOverlay.isTestIdVisible('dv-review-popup')).toBe(false);
  expect(await cleanOverlay.isTestIdVisible('dv-inline-trigger')).toBe(false);
  expect(await cleanOverlay.isTestIdVisible('dv-floating-pill')).toBe(false);
  expect(await cleanOverlay.isTestIdVisible('dv-toast')).toBe(false);
  await cleanOverlay.dispose();
  await cleanPage.close();

  // 2) Focused field icon appears only when focused, leaves on blur (Tab) and leaves on typing
  await seedProfileEntries([
    {
      fieldKey: 'linkedin',
      category: 'links',
      label: 'LinkedIn',
      value: 'https://www.linkedin.com/in/jordantaylor',
    },
  ]);
  const fieldPage = await context.newPage();
  await fieldPage.goto(`${primaryUrl}/audit/single-linkedin`);
  const fieldOverlay = await attachClosedOverlay(fieldPage);
  const liInput = fieldPage.getByTestId('only-linkedin');

  // Before focus -> nothing visible
  await fieldPage.waitForTimeout(400);
  expect(await fieldOverlay.isTestIdVisible('dv-inline-trigger')).toBe(false);

  // Focus -> small icon inside field appears
  await liInput.click();
  await fieldOverlay.waitForTestId('dv-inline-trigger', 3000);

  // Blur via Tab -> icon leaves immediately
  await fieldPage.keyboard.press('Tab');
  await fieldOverlay.waitForTestIdHidden('dv-inline-trigger', 2000);

  // Focus again -> icon returns -> typing hides it immediately
  await liInput.click();
  await fieldOverlay.waitForTestId('dv-inline-trigger', 3000);
  await fieldPage.keyboard.type('h');
  await fieldOverlay.waitForTestIdHidden('dv-inline-trigger', 2000);

  await fieldOverlay.dispose();
  await fieldPage.close();

  // 3) Post-submit save sheet sits top-right, auto-closes after 12s, and items stay waiting in toolbar popup
  const submitPage = await context.newPage();
  await submitPage.goto(`${primaryUrl}/audit/button-submit?inplace=1`);
  await submitPage.getByTestId('bs-name').fill('Morgan Ellis');
  await submitPage.getByTestId('bs-email').fill('morgan.ellis@example.net');
  await submitPage.getByTestId('bs-submit').click();

  const submitOverlay = await attachClosedOverlay(submitPage);
  await submitOverlay.waitForTestId('dv-review-popup', 3000);

  const sheetStyle = await submitOverlay.getComputedStyleByTestId('dv-review-popup');
  expect(sheetStyle.position).toBe('fixed');
  expect(sheetStyle.top).toBe('14px');
  expect(sheetStyle.right).toBe('14px');

  // Wait for 12s auto-close (move mouse away so hover doesn't pause the timer)
  await submitPage.mouse.move(10, 10);
  await submitOverlay.waitForTestIdHidden('dv-review-popup', 14_000);

  // Pending items MUST still be waiting in the toolbar popup!
  const popupPage = await context.newPage();
  await popupPage.goto(`chrome-extension://${extensionId}/popup.html`);
  await expect(popupPage.getByTestId('popup-pending-reviews')).toContainText(
    'morgan.ellis@example.net',
    { timeout: 3000 }
  );
  await popupPage.close();
  await submitOverlay.dispose();
  await submitPage.close();
  await clearPendingReviews();

  // 4) "Never on this site" blocks the host permanently from the inline bar
  const neverPage = await context.newPage();
  await neverPage.goto(`${crossOriginUrl}/audit/late-fields?mode=staggered&lateMs=50`);
  await neverPage.getByTestId('early-name').fill('Jordan Taylor');
  await neverPage.waitForTimeout(1600);
  await neverPage.reload({ waitUntil: 'domcontentloaded' });

  const neverOverlay = await attachClosedOverlay(neverPage);
  await neverOverlay.waitForTestId('dv-reload-prompt', 4000);
  await neverOverlay.clickByTestId('dv-never-site-btn');
  await neverOverlay.waitForTestIdHidden('dv-reload-prompt', 2000);

  // Reloading the blocked host shows nothing
  await neverPage.reload({ waitUntil: 'domcontentloaded' });
  await neverPage.waitForTimeout(600);
  expect(await neverOverlay.isTestIdVisible('dv-reload-prompt')).toBe(false);

  // Clean up blocked localhost domain so other tests aren't affected
  await sendRuntimeMessage({ type: 'REMOVE_BLOCKED_DOMAIN', domain: 'localhost' });
  await neverOverlay.dispose();
  await neverPage.close();
});

test('A16 [Phase 4 Exit Check]: save only ticked items, merge profiles, and delete everything cleanly', async () => {
  await sendRuntimeMessage({ type: 'DELETE_EVERYTHING' });

  // 1) Submit form -> untick GitHub in toolbar popup -> ONLY ticked Email enters Profile!
  const submitPage = await context.newPage();
  await submitPage.goto(`${primaryUrl}/audit/button-submit?inplace=1`);
  await submitPage.getByTestId('bs-email').fill('tick-only@acmelabs.io');
  await submitPage.getByTestId('bs-github').fill('https://github.com/should-not-save');
  await submitPage.getByTestId('bs-submit').click();
  await submitPage.waitForTimeout(400);
  await submitPage.close();

  const popupPage = await context.newPage();
  await popupPage.goto(`chrome-extension://${extensionId}/popup.html`);
  await expect(popupPage.getByTestId('popup-pending-reviews')).toBeVisible({ timeout: 3000 });
  // Untick GitHub checkbox
  await popupPage.getByLabel('Select GitHub').uncheck();
  await popupPage.getByRole('button', { name: /Save selected \(1\)/i }).click();
  await expect(popupPage.getByTestId('popup-pending-reviews')).toBeHidden({ timeout: 3000 });
  await popupPage.close();

  // Verify Email was saved and unticked GitHub was NOT saved
  const optPage = await context.newPage();
  await optPage.goto(`chrome-extension://${extensionId}/options.html`);
  await optPage.getByRole('button', { name: 'Profile', exact: true }).click();
  await expect(optPage.getByText('tick-only@acmelabs.io').first()).toBeVisible({ timeout: 3000 });
  await expect(optPage.getByText('should-not-save')).toHaveCount(0);

  // 2) Create a second person profile with an Instagram URL, then merge it into Personal
  await optPage.getByPlaceholder('New profile name').fill('Creator');
  await optPage.getByRole('button', { name: 'Add person' }).click();
  await expect(optPage.getByRole('button', { name: /Creator/i }).first()).toBeVisible({ timeout: 3000 });

  await optPage.getByRole('button', { name: /Add field/i }).click();
  await optPage.getByLabel('Field type').selectOption('instagram');
  await optPage.getByPlaceholder('Enter value').fill('instagram.com/jordan.art/?igshid=99');
  await optPage.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(optPage.getByText('https://www.instagram.com/jordan.art').first()).toBeVisible({
    timeout: 3000,
  });

  // Merge Creator into Personal
  await expect(optPage.getByTestId('dv-merge-profiles-form')).toBeVisible();
  const creatorOptVal = await optPage
    .getByTestId('dv-merge-source')
    .locator('option', { hasText: 'Creator' })
    .getAttribute('value');
  const personalOptVal = await optPage
    .getByTestId('dv-merge-target')
    .locator('option', { hasText: 'Personal' })
    .getAttribute('value');
  await optPage.getByTestId('dv-merge-source').selectOption(creatorOptVal!);
  await optPage.getByTestId('dv-merge-target').selectOption(personalOptVal!);
  await optPage.getByTestId('dv-merge-submit').click();

  await expect(optPage.getByText('https://www.instagram.com/jordan.art').first()).toBeVisible({
    timeout: 3000,
  });
  await expect(optPage.getByText('tick-only@acmelabs.io').first()).toBeVisible();

  // 3) Delete everything wipes profiles, fields, drafts, and pending reviews cleanly
  await optPage.getByTestId('dv-delete-everything-btn').click();
  await optPage.getByTestId('dv-delete-everything-confirm').click();
  await expect(optPage.getByText('No details saved yet')).toBeVisible({ timeout: 3000 });
  await optPage.close();
});

test('A17 [Phase 5]: custom draft retention, per-site override, and draft expiry display work in Options', async () => {
  // Capture a draft on primaryUrl so Drafts tab has a real entry
  const formPage = await context.newPage();
  await formPage.goto(`${primaryUrl}/audit/button-submit?inplace=1`);
  await formPage.getByTestId('bs-email').fill('expiry-check@acmelabs.io');
  await formPage.waitForTimeout(1400);
  await formPage.close();

  const optPage = await context.newPage();
  await optPage.goto(`chrome-extension://${extensionId}/options.html`);

  // 1) Drafts tab shows when the draft expires (default 3 days)
  await expect(optPage.getByTestId('dv-draft-expiry').first()).toBeVisible({ timeout: 3000 });
  await expect(optPage.getByTestId('dv-draft-expiry').first()).toContainText(/Expires in 3 days/i);

  // 2) Settings tab: set custom global retention (5 days) and a per-site override for 127.0.0.1 (14 days)
  await optPage.getByRole('button', { name: 'Settings', exact: true }).click();
  const retentionSelect = optPage
    .locator('label.dv-setting-row', { hasText: 'Keep drafts for' })
    .locator('select');
  await retentionSelect.selectOption('custom');
  await optPage.getByTestId('dv-custom-retention-days').fill('5');
  await optPage.getByTestId('dv-custom-retention-save').click();

  await optPage.getByTestId('dv-site-retention-domain').fill('127.0.0.1');
  await optPage.getByTestId('dv-site-retention-days').fill('14');
  await optPage.getByTestId('dv-site-retention-submit').click();
  await expect(optPage.getByTestId('dv-site-retention-section')).toContainText('127.0.0.1');
  await expect(optPage.getByTestId('dv-site-retention-section')).toContainText('14 days');

  // Reload Options -> both custom retention and per-site override persist, and Drafts expiry updates to 14 days!
  await optPage.reload();
  await expect(optPage.getByTestId('dv-draft-expiry').first()).toContainText(/Expires in 14 days/i, {
    timeout: 3000,
  });

  // Reset back to default 3 days and remove override so later tests stay clean
  await optPage.getByRole('button', { name: 'Settings', exact: true }).click();
  await optPage.getByLabel('Remove retention override for 127.0.0.1').click();
  await optPage
    .locator('label.dv-setting-row', { hasText: 'Keep drafts for' })
    .locator('select')
    .selectOption('3');
  await optPage.close();
});

test('A18 [Phase 7]: draft search shows grouped version history + one-click copy, and "What is saved about me" screen lists all stored data', async () => {
  // Capture 2 versions of a draft on primaryUrl
  const formPage = await context.newPage();
  await formPage.goto(`${primaryUrl}/audit/button-submit?inplace=1`);
  await formPage.getByTestId('bs-email').fill('phase7-v1@acmelabs.io');
  await formPage.waitForTimeout(1400);
  await formPage.getByTestId('bs-email').fill('phase7-v2@acmelabs.io');
  await formPage.waitForTimeout(1400);
  await formPage.close();

  const optPage = await context.newPage();
  await optPage.goto(`chrome-extension://${extensionId}/options.html`);

  // 1) Draft search shows grouped result with version history toggle & one-click copy
  await optPage.getByPlaceholder('Search drafts').fill('phase7-v');
  await expect(optPage.getByTestId('dv-search-history-toggle').first()).toBeVisible({
    timeout: 4000,
  });
  await expect(optPage.getByTestId('dv-search-copy').first()).toBeVisible();
  await optPage.getByTestId('dv-search-history-toggle').first().click();
  await expect(optPage.getByTestId('dv-search-history-list').first()).toContainText(
    'phase7-v1@acmelabs.io',
    { timeout: 3000 }
  );
  await expect(optPage.getByTestId('dv-search-history-list').first()).toContainText(
    'phase7-v2@acmelabs.io'
  );

  // 2) "What is saved about me" screen renders complete transparency ledger
  await optPage.getByTestId('dv-nav-mydata').click();
  await expect(optPage.getByTestId('dv-what-is-saved')).toBeVisible({ timeout: 3000 });
  await expect(optPage.getByTestId('dv-what-is-saved')).toContainText(/What is saved about me/i);
  await expect(optPage.getByTestId('dv-what-is-saved')).toContainText(/Zero FormUndo servers/i);
  await expect(optPage.getByTestId('dv-what-is-saved')).toContainText(/Temporary drafts/i);
  await expect(optPage.getByTestId('dv-what-is-saved')).toContainText(/Permanent profile/i);
  await optPage.close();
});

test('A19 [Phase 8]: zero-DOM idle footprint on form-less pages, 3-step onboarding flow, and i18n locale manifest', async () => {
  // 1) Built manifest declares default_locale: "en"
  const manifest = JSON.parse(readFileSync(join(EXTENSION_PATH, 'manifest.json'), 'utf-8')) as {
    default_locale?: string;
  };
  expect(manifest.default_locale).toBe('en');

  // 2) On a page with NO forms (and no pending reviews), FormUndo mounts ZERO overlay DOM nodes
  const cleanPage = await context.newPage();
  await cleanPage.goto(`${primaryUrl}/audit/no-forms`);
  await cleanPage.waitForTimeout(800);
  const hostCount = await cleanPage.locator('[data-formundo-ui="true"]').count();
  await cleanPage.close();
  expect(hostCount, 'Form-less idle page should not mount React/Shadow DOM overlay').toBe(0);

  // 3) 3-step First-Run Onboarding in Options: try demo -> choose retention -> finish local-only
  const optPage = await context.newPage();
  await optPage.goto(`chrome-extension://${extensionId}/options.html`);
  await expect(optPage.getByTestId('dv-onboarding-card')).toBeVisible({ timeout: 3000 });

  // Step 1: Try demo form -> simulate accidental clear -> restore
  await optPage.getByTestId('dv-demo-note').fill('My important job answer');
  await optPage.getByTestId('dv-demo-wipe').click();
  await expect(optPage.getByTestId('dv-demo-note')).toHaveValue('');
  await optPage.getByTestId('dv-demo-restore').click();
  await expect(optPage.getByTestId('dv-demo-note')).toHaveValue('My important job answer');
  await optPage.getByTestId('dv-onboarding-next').click();

  // Step 2: Choose draft retention time (7 days)
  await optPage.getByTestId('dv-onboarding-retention-7').click();
  await optPage.getByTestId('dv-onboarding-next').click();

  // Step 3: Finish local-only (optional Google sync clearly offered)
  await expect(optPage.getByTestId('dv-onboarding-card')).toContainText(/Google Drive/i);
  await optPage.getByTestId('dv-onboarding-finish').click();
  await expect(optPage.getByTestId('dv-onboarding-card')).toBeHidden({ timeout: 3000 });

  // Reload Options -> onboarding stays completed, and retention is 7 days
  await optPage.reload();
  await expect(optPage.getByTestId('dv-onboarding-card')).toBeHidden();
  await optPage.getByRole('button', { name: 'Settings', exact: true }).click();
  const retVal = await optPage
    .locator('label.dv-setting-row', { hasText: 'Keep drafts for' })
    .locator('select')
    .inputValue();
  expect(retVal).toBe('7');

  // Reset retention back to default 3 days for cleanliness
  await optPage
    .locator('label.dv-setting-row', { hasText: 'Keep drafts for' })
    .locator('select')
    .selectOption('3');
  await optPage.close();
});

test('A20 [Everyday UX]: split 6-box OTP saves zero copies, blur does not spam Save prompt, and parentName + dynamic DOB fill calendar/text/split fields', async () => {
  await clearPendingReviews();
  await sendRuntimeMessage({ type: 'CLEAR_ALL' });
  await sendRuntimeMessage({ type: 'CLEAR_PROFILE' });

  const page = await context.newPage();
  await page.goto(`${primaryUrl}/audit/everyday-otp-dob`);

  // 1) Type 6-digit OTP into split maxlength="1" boxes -> MUST save ZERO snapshots & ZERO pending items
  const digits = ['4', '8', '2', '9', '1', '0'];
  for (let i = 0; i < digits.length; i += 1) {
    const box = page.getByTestId(`otp-${i + 1}`);
    await box.fill(digits[i]!);
    await box.blur();
  }
  await page.waitForTimeout(1500);

  const pageDraftsAfterOtp = await sendRuntimeMessage<{
    ok: boolean;
    history?: Array<{ payload: { value: string } }>;
  }>({
    type: 'GET_PAGE_DRAFTS',
    canonicalUrl: `${primaryUrl}/audit/everyday-otp-dob`,
  });
  expect(pageDraftsAfterOtp.history ?? []).toHaveLength(0);

  // 2) Typing into a field & blurring WITHOUT submitting must NOT queue pending reviews or pop up Save sheet
  await page.getByTestId('ev-name').fill('Maya Lin');
  await page.getByTestId('ev-name').blur();
  await page.getByTestId('ev-random').fill('BK-99210');
  await page.getByTestId('ev-random').blur();
  await page.waitForTimeout(500);

  const pendingAfterBlur = await sendRuntimeMessage<{
    ok: boolean;
    pending?: Array<{ fieldKey: string; value: string }>;
  }>({ type: 'GET_PENDING_REVIEWS' });
  expect(pendingAfterBlur.pending ?? []).toHaveLength(0);

  await page.close();

  // 3) Seed Profile with Full Name, Parent Name, and Date of Birth (ISO) -> Autofill dynamically adapts every DOB format!
  await sendRuntimeMessage({ type: 'CLEAR_ALL' });
  await seedProfileEntries([
    { fieldKey: 'fullName', category: 'identity', label: 'Full Name', value: 'Maya Lin' },
    { fieldKey: 'parentName', category: 'identity', label: 'Parent / Guardian Name', value: 'David Lin' },
    { fieldKey: 'dateOfBirth', category: 'identity', label: 'Date of Birth', value: '1999-05-14' },
  ]);

  const fillPage = await context.newPage();
  await fillPage.goto(`${primaryUrl}/audit/everyday-otp-dob`);
  await fillPage.waitForTimeout(300);

  const overlay = await attachClosedOverlay(fillPage);
  await overlay.waitForTestId('dv-autofill-prompt', 3000);
  await overlay.clickButton(/Fill \d+ field/i, 'dv-autofill-prompt');
  await fillPage.waitForTimeout(300);

  await expect(fillPage.getByTestId('ev-name')).toHaveValue('Maya Lin');
  await expect(fillPage.getByTestId('ev-parent')).toHaveValue('David Lin');
  await expect(fillPage.getByTestId('ev-dob-cal')).toHaveValue('1999-05-14');
  await expect(fillPage.getByTestId('ev-dob-dmy')).toHaveValue('14/05/1999');
  await expect(fillPage.getByTestId('ev-dob-mdy')).toHaveValue('05/14/1999');
  await expect(fillPage.getByTestId('ev-dob-day')).toHaveValue('14');
  await expect(fillPage.getByTestId('ev-dob-month')).toHaveValue('5');
  await expect(fillPage.getByTestId('ev-dob-year')).toHaveValue('1999');

  // 4) Submitting with already-saved profile values + random non-link "Booking Reference" must queue ZERO spam prompts!
  await fillPage.getByTestId('ev-random').fill('BK-44100');
  await fillPage.getByTestId('ev-submit').click();
  await fillPage.waitForTimeout(400);
  const pendingAfterRepeatSubmit = await sendRuntimeMessage<{
    ok: boolean;
    pending?: Array<{ fieldKey: string; value: string }>;
  }>({ type: 'GET_PENDING_REVIEWS' });
  expect(pendingAfterRepeatSubmit.pending ?? []).toHaveLength(0);

  await overlay.dispose();
  await fillPage.close();
});
