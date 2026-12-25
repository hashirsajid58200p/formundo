import { createServer, type Server } from 'node:http';
import { readFileSync } from 'node:fs';
import { mkdtempSync, rmSync } from 'node:fs';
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

async function startFixtureServer(): Promise<{ server: Server; url: string }> {
  return new Promise((resolvePromise) => {
    const srv = createServer((req, res) => {
      const cleanPath = (req.url ?? '/').split('?')[0];
      const fileName =
        cleanPath === '/richtext'
          ? 'richtext-post.html'
          : cleanPath === '/profile-a'
            ? 'site-a-profile.html'
            : cleanPath === '/profile-b'
              ? 'site-b-different-schema.html'
              : 'react-job-app.html';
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

  userDataDir = mkdtempSync(join(tmpdir(), 'formundo-e2e-'));
  context = await chromium.launchPersistentContext(userDataDir, {
    channel: 'chromium',
    headless: true,
    args: [
      `--disable-extensions-except=${EXTENSION_PATH}`,
      `--load-extension=${EXTENSION_PATH}`,
      '--no-sandbox',
    ],
  });

  // Resolve MV3 extension ID from its service worker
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

test.describe.configure({ mode: 'serial' });

test('captures multi-field form + Shadow DOM across hard reload, restores all controlled fields, and excludes passwords/CC/OTP', async () => {
  const page = await context.newPage();
  const consoleErrors: string[] = [];
  page.on('pageerror', (err) => consoleErrors.push(err.message));
  page.on('console', (msg) => {
    if (msg.type() === 'error') consoleErrors.push(msg.text());
  });

  await page.goto(`${baseUrl}/apply`);

  // Fill regular + controlled + Shadow DOM fields AND sensitive fields
  await page.getByTestId('full-name').fill('Hashir Sajid');
  await page
    .getByTestId('cover-letter')
    .fill('Building zero-loss local encrypted browser infrastructure with WebCrypto AES-256-GCM.');
  await page.getByTestId('role-level').selectOption('senior');
  await page.locator('workday-field').locator('[data-testid="shadow-input"]').fill('https://github.com/hashir');

  // Sensitive inputs that MUST NEVER be captured
  await page.getByTestId('password-field').fill('TopSecretPassword!99');
  await page.getByTestId('card-field').fill('4111 1111 1111 1111');
  await page.getByTestId('otp-field').fill('849201');

  // Wait for 1.2s debounce capture -> floating pill stays hidden by default (zero webpage clutter)
  await page.waitForTimeout(1600);
  const overlayHost = page.locator('[data-formundo-ui="true"]');
  await expect(overlayHost.getByTestId('dv-floating-pill')).toBeHidden();

  // Hard reload the page -> all inputs reset to empty & all framework IDs are newly randomized!
  await page.reload({ waitUntil: 'domcontentloaded' });
  await expect(page.getByTestId('full-name')).toHaveValue('');
  await expect(page.getByTestId('cover-letter')).toHaveValue('');

  // Reload prompt appears -> open Browse (Time Machine) and verify all 4 non-sensitive fields were captured
  const reloadPrompt = overlayHost.getByTestId('dv-reload-prompt');
  await expect(reloadPrompt).toBeVisible({ timeout: 8000 });
  await expect(reloadPrompt).toContainText('Saved form found');
  await reloadPrompt.getByRole('button', { name: 'Browse' }).click();

  const restoreAllBtn = overlayHost.getByRole('button', { name: /Restore Entire Form \(4\)/i });
  await expect(restoreAllBtn).toBeVisible();

  // Verify zero sensitive fields appear in the overlay tabs
  await expect(overlayHost).not.toContainText('TopSecretPassword!99');
  await expect(overlayHost).not.toContainText('4111 1111 1111 1111');
  await expect(overlayHost).not.toContainText('849201');

  await restoreAllBtn.click();

  // Verify DOM values AND React-style controlled state mirror were all restored cleanly
  await expect(page.getByTestId('full-name')).toHaveValue('Hashir Sajid');
  await expect(page.getByTestId('cover-letter')).toHaveValue(
    'Building zero-loss local encrypted browser infrastructure with WebCrypto AES-256-GCM.'
  );
  await expect(page.getByTestId('role-level')).toHaveValue('senior');
  await expect(
    page.locator('workday-field').locator('[data-testid="shadow-input"]')
  ).toHaveValue('https://github.com/hashir');

  const mirror = JSON.parse((await page.getByTestId('state-mirror').textContent()) ?? '{}');
  expect(mirror).toEqual({
    fullName: 'Hashir Sajid',
    coverLetter:
      'Building zero-loss local encrypted browser infrastructure with WebCrypto AES-256-GCM.',
    roleLevel: 'senior',
    portfolioUrl: 'https://github.com/hashir',
  });

  // Sensitive fields remain empty
  await expect(page.getByTestId('password-field')).toHaveValue('');
  await expect(page.getByTestId('card-field')).toHaveValue('');
  await expect(page.getByTestId('otp-field')).toHaveValue('');

  expect(consoleErrors).toEqual([]);
  await page.close();
});

test('Accidental-Wipe Shield freezes >80-char draft before Ctrl+A Backspace and restores it', async () => {
  const page = await context.newPage();
  const consoleErrors: string[] = [];
  page.on('pageerror', (err) => consoleErrors.push(err.message));

  await page.goto(`${baseUrl}/apply?wipe=1`);

  const longDraft =
    'This is a long engineering architecture draft exceeding eighty characters that must be frozen automatically if accidentally cleared.';
  const textarea = page.getByTestId('cover-letter');
  await textarea.click();
  await textarea.fill(longDraft);

  // Immediately wipe all text via Ctrl+A -> Backspace (before debounce even fires!)
  await page.keyboard.press('Control+a');
  await page.keyboard.press('Backspace');
  await expect(textarea).toHaveValue('');

  // Pre-Wipe Shield toast should appear with a Recover button
  const overlayHost = page.locator('[data-formundo-ui="true"]');
  const toast = overlayHost.getByTestId('dv-toast');
  await expect(toast).toBeVisible({ timeout: 5000 });
  await expect(toast).toContainText(/Pre-Wipe Shield/i);

  await toast.getByRole('button', { name: 'Recover' }).click();
  await expect(overlayHost.getByTestId('dv-snapshot-preview')).toContainText(
    'long engineering architecture draft'
  );

  await overlayHost.getByRole('button', { name: /Restore This Version/i }).click();
  await expect(textarea).toHaveValue(longDraft);

  expect(consoleErrors).toEqual([]);
  await page.close();
});

test('captures and restores contenteditable rich-text composer via synthetic ClipboardEvent paste', async () => {
  const page = await context.newPage();
  const consoleErrors: string[] = [];
  page.on('pageerror', (err) => consoleErrors.push(err.message));

  await page.goto(`${baseUrl}/richtext`);

  const composer = page.getByTestId('richtext-composer');
  await composer.click();
  await page.keyboard.type('Drafting a rich technical post for Lexical and ProseMirror editors.');

  await page.waitForTimeout(1600);
  await expect(
    page.locator('[data-formundo-ui="true"]').locator('[data-testid="dv-floating-pill"]')
  ).toBeHidden();

  // Hard reload -> composer is empty
  await page.reload({ waitUntil: 'domcontentloaded' });
  await expect(composer).toHaveText('');

  // Trigger Time-Machine with Alt+Shift+R keyboard shortcut
  await page.keyboard.press('Alt+Shift+R');
  const overlayHost = page.locator('[data-formundo-ui="true"]');
  await expect(overlayHost.getByRole('button', { name: /Restore This Version/i })).toBeVisible({
    timeout: 5000,
  });

  await overlayHost.getByRole('button', { name: /Restore This Version/i }).click();

  await expect(composer).toContainText(
    'Drafting a rich technical post for Lexical and ProseMirror editors.'
  );
  const astState = JSON.parse((await page.getByTestId('ast-state').textContent()) ?? '{}');
  expect(astState.text).toBe('Drafting a rich technical post for Lexical and ProseMirror editors.');
  expect(astState.lastRestoreViaPaste).toBe(true);

  expect(consoleErrors).toEqual([]);
  await page.close();
});

test('shows post-reload recovery prompt and inline field popover for empty fields', async () => {
  const page = await context.newPage();
  const consoleErrors: string[] = [];
  page.on('pageerror', (err) => consoleErrors.push(err.message));

  await page.goto(`${baseUrl}/apply-ux`);

  const nameInput = page.getByTestId('full-name');
  const coverInput = page.getByTestId('cover-letter');
  await nameInput.fill('Amina Tariq');
  await coverInput.fill('Drafting clean browser recovery workflows.');

  const overlayHost = page.locator('[data-formundo-ui="true"]');
  await page.waitForTimeout(1600);
  await expect(overlayHost.getByTestId('dv-floating-pill')).toBeHidden();

  // Hard reload -> Post-Reload Recovery Prompt appears automatically
  await page.reload({ waitUntil: 'domcontentloaded' });
  const reloadPrompt = overlayHost.getByTestId('dv-reload-prompt');
  await expect(reloadPrompt).toBeVisible({ timeout: 8000 });
  await expect(reloadPrompt).toContainText('Saved form found');
  await expect(reloadPrompt).toContainText('2 fields ready');

  // Dismiss reload prompt and verify inline field icon stays hidden by default
  await reloadPrompt.getByRole('button', { name: 'Dismiss recovery prompt' }).click();
  await expect(reloadPrompt).toBeHidden();

  await nameInput.click();
  await page.waitForTimeout(300);
  await expect(overlayHost.getByTestId('dv-inline-trigger')).toBeHidden();

  // Opt-in to inline field trigger in Settings and verify it still works when enabled
  const optPage = await context.newPage();
  await optPage.goto(`chrome-extension://${extensionId}/options.html`);
  await optPage.evaluate(async () => {
    const runtime = (
      globalThis as unknown as {
        chrome?: { runtime: { sendMessage: (msg: unknown) => Promise<unknown> } };
      }
    ).chrome?.runtime;
    await runtime?.sendMessage({ type: 'UPDATE_CONFIG', patch: { showInlineTrigger: true } });
  });
  await optPage.close();

  await page.reload({ waitUntil: 'domcontentloaded' });
  await expect(reloadPrompt).toBeVisible({ timeout: 8000 });
  await reloadPrompt.getByRole('button', { name: 'Dismiss recovery prompt' }).click();

  await nameInput.click();
  const inlineTrigger = overlayHost.getByTestId('dv-inline-trigger');
  await expect(inlineTrigger).toBeVisible({ timeout: 5000 });
  await inlineTrigger.click();

  const inlinePopover = overlayHost.getByTestId('dv-inline-popover');
  await expect(inlinePopover).toBeVisible();
  await expect(inlinePopover).toContainText('Saved drafts (1)');
  await expect(inlinePopover).toContainText('Amina Tariq');

  await inlinePopover.getByRole('button', { name: 'Restore', exact: true }).click();
  await expect(nameInput).toHaveValue('Amina Tariq');

  // Reset opt-in back to quiet default
  const resetPage = await context.newPage();
  await resetPage.goto(`chrome-extension://${extensionId}/options.html`);
  await resetPage.evaluate(async () => {
    const runtime = (
      globalThis as unknown as {
        chrome?: { runtime: { sendMessage: (msg: unknown) => Promise<unknown> } };
      }
    ).chrome?.runtime;
    await runtime?.sendMessage({ type: 'UPDATE_CONFIG', patch: { showInlineTrigger: false } });
  });
  await resetPage.close();

  // Reload again and verify 1-click Restore all on the recovery prompt
  await page.reload({ waitUntil: 'domcontentloaded' });
  await expect(reloadPrompt).toBeVisible({ timeout: 8000 });
  await reloadPrompt.getByRole('button', { name: /Restore all/i }).click();

  await expect(nameInput).toHaveValue('Amina Tariq');
  await expect(coverInput).toHaveValue('Drafting clean browser recovery workflows.');
  const mirror = JSON.parse((await page.getByTestId('state-mirror').textContent()) ?? '{}');
  expect(mirror.fullName).toBe('Amina Tariq');
  expect(mirror.coverLetter).toBe('Drafting clean browser recovery workflows.');

  expect(consoleErrors).toEqual([]);
  await page.close();
});

test('learns personal profile from Site A and dynamically autofills differently-named fields on Site B, while keeping Page Draft priority on reload', async () => {
  const pageA = await context.newPage();
  const consoleErrors: string[] = [];
  pageA.on('pageerror', (err) => consoleErrors.push(err.message));

  // Isolate from earlier serial tests (pending queue + extra people profiles).
  await pageA.goto(`chrome-extension://${extensionId}/options.html`);
  await pageA.evaluate(async () => {
    const runtime = (
      globalThis as unknown as {
        chrome?: { runtime: { sendMessage: (msg: unknown) => Promise<unknown> } };
      }
    ).chrome?.runtime;
    if (!runtime) return;
    const pendingRes = (await runtime.sendMessage({ type: 'GET_PENDING_REVIEWS' })) as {
      ok: boolean;
      pending?: Array<{ id: string }>;
    };
    if (pendingRes?.ok && pendingRes.pending?.length) {
      await runtime.sendMessage({
        type: 'DISMISS_PENDING_REVIEW',
        ids: pendingRes.pending.map((p) => p.id),
      });
    }
    const listRes = (await runtime.sendMessage({ type: 'LIST_PROFILES' })) as {
      ok: boolean;
      profiles?: Array<{ id: string }>;
      activeProfileId?: string | null;
    };
    const profiles = listRes.profiles ?? [];
    const keepId = listRes.activeProfileId ?? profiles[0]?.id;
    for (const profile of profiles) {
      if (keepId && profile.id !== keepId) {
        await runtime.sendMessage({ type: 'DELETE_PROFILE', profileId: profile.id });
      }
    }
    if (keepId) {
      await runtime.sendMessage({ type: 'SET_ACTIVE_PROFILE', profileId: keepId });
    }
    await runtime.sendMessage({ type: 'CLEAR_PROFILE' });
  });

  // 1. Fill Site A (snake_case fields + country + custom Discord Handle) and submit
  await pageA.goto(`${baseUrl}/profile-a`);
  await pageA.getByTestId('a-first').fill('Hashir');
  await pageA.getByTestId('a-last').fill('Sajid');
  await pageA.getByTestId('a-email').fill('hashir@formundo.dev');
  await pageA.getByTestId('a-github').fill('https://github.com/hashirsajid');
  await pageA.getByTestId('a-country').selectOption('pakistan');
  await pageA.getByTestId('a-discord').fill('hashir#42');
  await pageA.getByTestId('a-submit').click();
  // Phase 5: confirm via in-page review popup (Save to Profile).
  const reviewPopup = pageA.locator('[data-formundo-ui="true"]').getByTestId('dv-review-popup');
  await expect(reviewPopup).toBeVisible({ timeout: 2500 });
  await expect(reviewPopup).toContainText(/suggestions? ready for review/);
  await reviewPopup.getByRole('button', { name: 'Save to Profile' }).click();
  await expect(reviewPopup).toBeHidden({ timeout: 2500 });
  await pageA.close();

  // 2. Open brand-new Site B with completely different field names (camelCase, ISO select, custom synonym)
  const pageB = await context.newPage();
  pageB.on('pageerror', (err) => consoleErrors.push(err.message));
  await pageB.goto(`${baseUrl}/profile-b`);

  const overlayHost = pageB.locator('[data-formundo-ui="true"]');
  const autofillPrompt = overlayHost.getByTestId('dv-autofill-prompt');
  await expect(autofillPrompt).toBeVisible({ timeout: 8000 });
  await expect(autofillPrompt).toContainText('Autofill ready');
  await expect(autofillPrompt).toContainText('5 fields matched from Profile');

  // 1-click Fill -> auto-joins firstName+lastName, fuzzy-matches PK for Pakistan, matches custom Discord Username!
  await autofillPrompt.getByRole('button', { name: /Fill 5 fields/i }).click();

  await expect(pageB.getByTestId('b-fullname')).toHaveValue('Hashir Sajid');
  await expect(pageB.getByTestId('b-email')).toHaveValue('hashir@formundo.dev');
  await expect(pageB.getByTestId('b-github')).toHaveValue('https://github.com/hashirsajid');
  await expect(pageB.getByTestId('b-country')).toHaveValue('PK');
  await expect(pageB.getByTestId('b-discord')).toHaveValue('hashir#42');

  // 3. Manually edit email on Site B, wait for draft save, then hard reload -> Page Draft wins over Profile!
  await pageB.getByTestId('b-email').fill('conference-alias@formundo.dev');
  await pageB.waitForTimeout(1600);

  await pageB.reload({ waitUntil: 'domcontentloaded' });
  const reloadPrompt = overlayHost.getByTestId('dv-reload-prompt');
  await expect(reloadPrompt).toBeVisible({ timeout: 8000 });
  await expect(reloadPrompt).toContainText('Saved form found');
  await reloadPrompt.getByRole('button', { name: /Restore all/i }).click();
  await expect(pageB.getByTestId('b-email')).toHaveValue('conference-alias@formundo.dev');

  expect(consoleErrors).toEqual([]);
  await pageB.close();
});

test('Options Vault Explorer displays encrypted sessions, supports search, and enforces Passphrase Lock', async () => {
  const page = await context.newPage();
  const consoleErrors: string[] = [];
  page.on('pageerror', (err) => consoleErrors.push(err.message));

  await page.goto(`chrome-extension://${extensionId}/options.html`);

  await expect(page.getByRole('heading', { name: 'FormUndo', level: 1 })).toBeVisible();
  await expect(page.getByText('Careers — Senior Systems Engineer Application').first()).toBeVisible({
    timeout: 5000,
  });

  // Global search across decrypted drafts
  const searchInput = page.getByPlaceholder(/Search drafts/i);
  await searchInput.fill('Lexical');
  await expect(page.getByText(/Search Results/i)).toBeVisible({ timeout: 5000 });
  await expect(page.getByText(/Drafting a rich technical post/i)).toBeVisible();

  // Verify Profile tab shows learned fields across sites
  await page.getByRole('button', { name: 'Profile', exact: true }).click();
  await expect(page.getByText('hashir@formundo.dev').first()).toBeVisible({ timeout: 5000 });
  await expect(page.getByText('hashir#42').first()).toBeVisible();

  // Switch to Security tab -> enable Passphrase Lock -> Lock -> Unlock
  await page.getByRole('button', { name: 'Security', exact: true }).click();
  await page.getByPlaceholder(/New vault passphrase/i).fill('VaultSecret#2026');
  await page.getByPlaceholder(/Confirm vault passphrase/i).fill('VaultSecret#2026');
  await page.getByRole('button', { name: /Enable Passphrase Lock/i }).click();
  await expect(page.getByText(/Passphrase Lock Active/i)).toBeVisible({ timeout: 10_000 });

  await page.getByRole('button', { name: /Lock Now/i }).click();
  await page.getByRole('button', { name: 'Drafts', exact: true }).click();
  await expect(page.getByRole('heading', { name: /Unlock FormUndo/i })).toBeVisible();

  await page.getByPlaceholder('Vault passphrase').fill('VaultSecret#2026');
  await page.getByRole('button', { name: 'Unlock Vault' }).click();
  await expect(page.getByText('Careers — Senior Systems Engineer Application').first()).toBeVisible({
    timeout: 10_000,
  });

  expect(consoleErrors).toEqual([]);
  await page.close();
});
