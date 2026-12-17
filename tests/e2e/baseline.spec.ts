import { createServer, type Server } from 'node:http';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { chromium, expect, test, type BrowserContext } from '@playwright/test';

const EXTENSION_PATH = resolve(process.cwd(), '.output/chrome-mv3');
const FIXTURES_DIR = resolve(process.cwd(), 'tests/e2e/fixtures');

let server: Server;
let baseUrl: string;
let context: BrowserContext;
let userDataDir: string;
let extensionId: string;

function resolveFixtureFile(pathname: string): string {
  if (pathname.startsWith('/jobs/acme/apply')) return 'job-multistep.html';
  if (pathname.startsWith('/jobs/failure')) return 'job-failure-modes.html';
  if (pathname.startsWith('/links')) return 'link-variants.html';
  if (pathname.startsWith('/two-people')) return 'two-people.html';
  return 'react-job-app.html';
}

async function startFixtureServer(): Promise<{ server: Server; url: string }> {
  return new Promise((resolvePromise) => {
    const srv = createServer((req, res) => {
      const cleanPath = (req.url ?? '/').split('?')[0] ?? '/';
      const fileName = resolveFixtureFile(cleanPath);
      const html = readFileSync(join(FIXTURES_DIR, fileName), 'utf-8');
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
      res.end(html);
    });
    srv.listen(0, '127.0.0.1', () => {
      const addr = srv.address();
      const port = typeof addr === 'object' && addr ? addr.port : 0;
      resolvePromise({ server: srv, url: `http://127.0.0.1:${port}` });
    });
  });
}

test.beforeAll(async () => {
  const started = await startFixtureServer();
  server = started.server;
  baseUrl = started.url;

  userDataDir = mkdtempSync(join(tmpdir(), 'formundo-baseline-'));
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
  server?.close();
  if (userDataDir) {
    rmSync(userDataDir, { recursive: true, force: true });
  }
});

test.describe.configure({ mode: 'default' });

/** Accept queued learn candidates via SW (used when a test needs Profile without driving the popup). */
async function acceptAllPendingReviews(ctx: BrowserContext, extId: string): Promise<number> {
  const page = await ctx.newPage();
  try {
    await page.goto(`chrome-extension://${extId}/options.html`);
    return await page.evaluate(async () => {
      const runtime = (
        globalThis as unknown as {
          chrome?: { runtime: { sendMessage: (msg: unknown) => Promise<unknown> } };
        }
      ).chrome?.runtime;
      if (!runtime) return 0;
      const pendingRes = (await runtime.sendMessage({ type: 'GET_PENDING_REVIEWS' })) as {
        ok: boolean;
        pending?: Array<{ id: string }>;
      };
      if (!pendingRes?.ok || !pendingRes.pending?.length) return 0;
      const ids = pendingRes.pending.map((p) => p.id);
      const acceptRes = (await runtime.sendMessage({
        type: 'ACCEPT_PENDING_REVIEW',
        ids,
      })) as { ok: boolean; accepted?: number };
      return acceptRes?.ok ? (acceptRes.accepted ?? ids.length) : 0;
    });
  } finally {
    await page.close();
  }
}

test('B1 [Phases 2 & 5]: submitting a form must not silently write to Profile and must show a review popup', async () => {
  const page = await context.newPage();
  await page.goto(`${baseUrl}/links/b1/source`);

  await page.getByTestId('src-email').fill('review-gate@formundo.dev');
  await page.getByTestId('src-github').fill('https://github.com/reviewgate');
  await page.getByTestId('src-submit').click();

  const overlayHost = page.locator('[data-formundo-ui="true"]');
  await expect(overlayHost.getByTestId('dv-review-popup')).toBeVisible({ timeout: 2500 });

  // Verify nothing was silently written to Profile before user confirms
  const optPage = await context.newPage();
  await optPage.goto(`chrome-extension://${extensionId}/options.html`);
  await optPage.getByRole('button', { name: 'Profile', exact: true }).click();
  await expect(optPage.getByText('review-gate@formundo.dev')).toHaveCount(0);

  await optPage.close();
  await page.close();
});

test('B2 [Phases 2 & 3]: long free-text bio textarea (>200 chars) must stay draft-only and never enter Profile', async () => {
  const page = await context.newPage();
  await page.goto(`${baseUrl}/jobs/acme/apply/bio-check/step-2`);

  const longBio =
    'I have spent the last eight years building distributed systems, local-first browser extensions, encrypted storage engines, and developer tooling across TypeScript, Rust, and WebCrypto. I enjoy collaborating closely with product teams on resilient UX.';
  expect(longBio.length).toBeGreaterThan(200);

  const bioEl = page.getByTestId('ms-bio');
  await bioEl.fill(longBio);
  // Trigger blur/change so passive learn path runs (queues pending only when valid)
  await bioEl.blur();
  await page.waitForTimeout(400);

  const optPage = await context.newPage();
  await optPage.goto(`chrome-extension://${extensionId}/options.html`);
  await optPage.getByRole('button', { name: 'Profile', exact: true }).click();
  await expect(optPage.getByText(longBio.slice(0, 60))).toHaveCount(0);

  await optPage.close();
  await page.close();
});

test('B3 [Phase 3]: link fields normalize messy URLs and autofill into target format (full URL, path, handle, maxlength)', async () => {
  const srcPage = await context.newPage();
  await srcPage.goto(`${baseUrl}/links/b3/source`);

  await srcPage.getByTestId('src-email').fill('links-user@formundo.dev');
  await srcPage.getByTestId('src-linkedin').fill('linkedin.com/in/hashirsajid/?utm_source=share');
  await srcPage.getByTestId('src-github').fill('https://github.com/hashirsajid/');
  await srcPage.getByTestId('src-twitter').fill('https://x.com/hashirdev?s=21');
  await srcPage.getByTestId('src-website').fill('hashir.dev/');
  await srcPage.getByTestId('src-submit').click();
  await srcPage.waitForTimeout(500);
  await srcPage.close();

  const accepted = await acceptAllPendingReviews(context, extensionId);
  expect(accepted).toBeGreaterThanOrEqual(4);

  const targetPage = await context.newPage();
  await targetPage.goto(`${baseUrl}/links/b3/targets`);

  const overlayHost = targetPage.locator('[data-formundo-ui="true"]');
  const autofillPrompt = overlayHost.getByTestId('dv-autofill-prompt');
  await expect(autofillPrompt).toBeVisible({ timeout: 5000 });
  await autofillPrompt.getByRole('button', { name: /Fill \d+ fields?/i }).click();

  await expect(targetPage.getByTestId('t-li-full')).toHaveValue(
    'https://www.linkedin.com/in/hashirsajid'
  );
  await expect(targetPage.getByTestId('t-li-path')).toHaveValue('in/hashirsajid');
  await expect(targetPage.getByTestId('t-li-handle')).toHaveValue('hashirsajid');

  const maxLenVal = await targetPage.getByTestId('t-li-maxlength').inputValue();
  expect(maxLenVal.length).toBeGreaterThan(0);
  expect(maxLenVal.length).toBeLessThanOrEqual(20);
  expect(maxLenVal).toContain('hashirsajid');

  await expect(targetPage.getByTestId('t-gh-profile-url')).toHaveValue(
    'https://github.com/hashirsajid'
  );
  await expect(targetPage.getByTestId('t-gh-handle')).toHaveValue(/^@?hashirsajid$/);
  await expect(targetPage.getByTestId('t-x-handle')).toHaveValue(/^@?hashirdev$/);
  await expect(targetPage.getByTestId('t-website')).toHaveValue('https://hashir.dev');

  await targetPage.close();
});

test('B4 [Phase 4]: two different people in one browser session must separate into distinct profiles', async () => {
  const page = await context.newPage();
  await page.goto(`${baseUrl}/two-people`);

  // Person A
  await page.getByTestId('tp-name').fill('Hashir Sajid');
  await page.getByTestId('tp-email').fill('hashir-person-a@formundo.dev');
  await page.getByTestId('tp-phone').fill('+92 300 1234567');
  await page.getByTestId('tp-github').fill('https://github.com/hashira');
  await page.getByTestId('tp-city').fill('Lahore');
  await page.getByTestId('tp-submit').click();
  await page.waitForTimeout(400);

  // Person B on the same browser
  await page.getByTestId('tp-name').fill('Sara Ahmed');
  await page.getByTestId('tp-email').fill('sara-person-b@designstudio.io');
  await page.getByTestId('tp-phone').fill('+44 7700 900123');
  await page.getByTestId('tp-github').fill('https://github.com/saraahmed');
  await page.getByTestId('tp-city').fill('London');
  await page.getByTestId('tp-submit').click();
  await page.waitForTimeout(400);

  // Expect multi-profile switcher with distinct people (shared context may already have others)
  const optPage = await context.newPage();
  await optPage.goto(`chrome-extension://${extensionId}/options.html`);
  await optPage.getByRole('button', { name: 'Profile', exact: true }).click();
  const profileItems = optPage.locator('[data-testid="dv-profile-list-item"]');
  await expect(profileItems.first()).toBeVisible({ timeout: 2500 });
  expect(await profileItems.count()).toBeGreaterThanOrEqual(2);
  await expect(profileItems.filter({ hasText: 'Hashir Sajid' })).toHaveCount(1);
  await expect(profileItems.filter({ hasText: 'Sara Ahmed' })).toHaveCount(1);

  await optPage.close();
  await page.close();
});

test('B5 [Phase 7]: late-rendered field (600ms after load) should trigger Reload Recovery Prompt and restore', async () => {
  const page = await context.newPage();
  await page.goto(`${baseUrl}/jobs/acme/apply/step-1?lateMs=600`);

  const lateCompany = page.getByTestId('ms-late-company');
  await expect(lateCompany).toBeVisible({ timeout: 3000 });
  await lateCompany.fill('Acme Systems Corp');

  const overlayHost = page.locator('[data-formundo-ui="true"]');
  await expect(overlayHost.getByTestId('dv-floating-pill')).toContainText('1 snapshot', {
    timeout: 5000,
  });

  // Reload: lateCompany renders at 600ms (after the current 150ms one-shot reload check)
  await page.reload({ waitUntil: 'domcontentloaded' });
  await expect(lateCompany).toBeVisible({ timeout: 3000 });

  const reloadPrompt = overlayHost.getByTestId('dv-reload-prompt');
  await expect(reloadPrompt).toBeVisible({ timeout: 2500 });
  await reloadPrompt.getByRole('button', { name: /Restore all/i }).click();
  await expect(lateCompany).toHaveValue('Acme Systems Corp');

  await page.close();
});

test('B6 [Phase 7]: SPA pushState step transition should trigger Reload Recovery Prompt for saved step drafts', async () => {
  const page = await context.newPage();
  await page.goto(`${baseUrl}/jobs/acme/apply/step-2`);

  const editor = page.getByTestId('ms-cover-editor');
  await editor.click();
  await page.keyboard.type('Step 2 saved cover letter draft across SPA pushState navigation.');

  const overlayHost = page.locator('[data-formundo-ui="true"]');
  await expect(overlayHost.getByTestId('dv-floating-pill')).toBeVisible({ timeout: 5000 });

  // Start fresh on Step 1 and advance to Step 2 via SPA history.pushState (no full reload)
  await page.goto(`${baseUrl}/jobs/acme/apply/step-1`);
  await page.getByTestId('ms-next-1').click();
  await expect(page.getByTestId('step-2-container')).toBeVisible();

  const reloadPrompt = overlayHost.getByTestId('dv-reload-prompt');
  await expect(reloadPrompt).toBeVisible({ timeout: 2500 });

  await page.close();
});

test('B7 [Phase 7]: custom ARIA combobox dropdown should be captured and restored across reload', async () => {
  const page = await context.newPage();
  await page.goto(`${baseUrl}/jobs/acme/apply/dd-only/step-2`);

  const ddBtn = page.getByTestId('ms-work-auth-btn');
  await ddBtn.click();
  await page.getByRole('option', { name: 'Require Sponsorship' }).click();
  await expect(ddBtn).toHaveText('Require Sponsorship');

  // Wait longer than debounce to see if anything gets saved
  await page.waitForTimeout(1800);
  await page.reload({ waitUntil: 'domcontentloaded' });

  const overlayHost = page.locator('[data-formundo-ui="true"]');
  const reloadPrompt = overlayHost.getByTestId('dv-reload-prompt');
  await expect(reloadPrompt).toBeVisible({ timeout: 2500 });
  await reloadPrompt.getByRole('button', { name: /Restore all/i }).click();
  await expect(ddBtn).toHaveText('Require Sponsorship');

  await page.close();
});

test('B8 [Phase 7]: rapid typing followed immediately by failed submit that clears the form must still preserve the draft', async () => {
  const page = await context.newPage();
  await page.goto(`${baseUrl}/jobs/failure/rapid-clear?mode=failed-submit`);

  const answerText =
    'Rapidly typed custom motivation answer right before hitting submit on an unstable portal.';
  await page.getByTestId('fail-answer').fill(answerText);
  // Immediately click submit BEFORE the 1.2s debounce fires; fixture wipes DOM values without firing input event
  await page.getByTestId('fail-submit').click();

  await expect(page.getByTestId('fail-banner')).toContainText('HTTP 500');
  await expect(page.getByTestId('fail-answer')).toHaveValue('');

  // Draft should have been flushed on submit click so user can recover it via floating pill or inline popover
  const overlayHost = page.locator('[data-formundo-ui="true"]');
  await expect(overlayHost.getByTestId('dv-floating-pill')).toBeVisible({ timeout: 2500 });

  await page.close();
});

test('B9 [Baseline Control — currently passes]: session-expiry redirect with new session_id query param still recovers debounced draft', async () => {
  const page = await context.newPage();
  await page.goto(`${baseUrl}/jobs/failure?mode=failed-submit&session_id=sess_initial`);

  const draftText = 'Detailed engineering answer saved before session timeout occurred.';
  await page.getByTestId('fail-answer').fill(draftText);

  const overlayHost = page.locator('[data-formundo-ui="true"]');
  await expect(overlayHost.getByTestId('dv-floating-pill')).toContainText('1 snapshot', {
    timeout: 5000,
  });

  // Trigger session expiry -> redirects to ?mode=session-expired -> click return -> ?session_id=reauth_...
  await page.getByTestId('trigger-session-expiry').click();
  await expect(page.getByTestId('session-expired-view')).toBeVisible();
  await page.getByTestId('return-after-expiry').click();

  const reloadPrompt = overlayHost.getByTestId('dv-reload-prompt');
  await expect(reloadPrompt).toBeVisible({ timeout: 5000 });
  await reloadPrompt.getByRole('button', { name: /Restore all/i }).click();
  await expect(page.getByTestId('fail-answer')).toHaveValue(draftText);

  await page.close();
});
