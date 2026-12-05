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
      const fileName = cleanPath === '/richtext' ? 'richtext-post.html' : 'react-job-app.html';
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

  userDataDir = mkdtempSync(join(tmpdir(), 'draftvault-e2e-'));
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

  // Wait for 1.2s debounce capture -> exactly 4 non-sensitive snapshots saved (0 of the 3 sensitive fields)
  const pill = page.locator('[data-draftvault-ui="true"]').locator('[data-testid="dv-floating-pill"]');
  await expect(pill).toContainText('4 snapshots', { timeout: 8000 });

  // Hard reload the page -> all inputs reset to empty & all framework IDs are newly randomized!
  await page.reload({ waitUntil: 'domcontentloaded' });
  await expect(page.getByTestId('full-name')).toHaveValue('');
  await expect(page.getByTestId('cover-letter')).toHaveValue('');

  // Re-open DraftVault Time-Machine overlay from floating pill and click "Restore Entire Form"
  await expect(pill).toBeVisible({ timeout: 8000 });
  await pill.click();

  const overlayHost = page.locator('[data-draftvault-ui="true"]');
  const restoreAllBtn = overlayHost.getByRole('button', { name: /Restore Entire Form/i });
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
  const overlayHost = page.locator('[data-draftvault-ui="true"]');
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

  const pill = page.locator('[data-draftvault-ui="true"]').locator('[data-testid="dv-floating-pill"]');
  await expect(pill).toBeVisible({ timeout: 8000 });

  // Hard reload -> composer is empty
  await page.reload({ waitUntil: 'domcontentloaded' });
  await expect(composer).toHaveText('');

  // Trigger Time-Machine with Alt+Shift+R keyboard shortcut
  await page.keyboard.press('Alt+Shift+R');
  const overlayHost = page.locator('[data-draftvault-ui="true"]');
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

test('Options Vault Explorer displays encrypted sessions, supports search, and enforces Passphrase Lock', async () => {
  const page = await context.newPage();
  const consoleErrors: string[] = [];
  page.on('pageerror', (err) => consoleErrors.push(err.message));

  await page.goto(`chrome-extension://${extensionId}/options.html`);

  await expect(page.getByRole('heading', { name: 'DraftVault Explorer' })).toBeVisible();
  await expect(page.getByText('Careers — Senior Systems Engineer Application')).toBeVisible({
    timeout: 5000,
  });

  // Global search across decrypted drafts
  const searchInput = page.getByPlaceholder(/Search decrypted drafts/i);
  await searchInput.fill('Lexical');
  await expect(page.getByText(/Search Results/i)).toBeVisible({ timeout: 5000 });
  await expect(page.getByText(/Drafting a rich technical post/i)).toBeVisible();

  // Switch to Security & Lock tab -> enable Passphrase Lock -> Lock -> Unlock
  await page.getByRole('button', { name: /Security & Lock/i }).click();
  await page.getByPlaceholder(/New vault passphrase/i).fill('VaultSecret#2026');
  await page.getByPlaceholder(/Confirm vault passphrase/i).fill('VaultSecret#2026');
  await page.getByRole('button', { name: /Enable Passphrase Lock/i }).click();
  await expect(page.getByText(/Passphrase Lock Active/i)).toBeVisible({ timeout: 10_000 });

  await page.getByRole('button', { name: /Lock Now/i }).click();
  await page.getByRole('button', { name: /Vault Explorer/i }).click();
  await expect(page.getByRole('heading', { name: /Unlock DraftVault/i })).toBeVisible();

  await page.getByPlaceholder('Vault passphrase').fill('VaultSecret#2026');
  await page.getByRole('button', { name: 'Unlock Vault' }).click();
  await expect(page.getByText('Careers — Senior Systems Engineer Application')).toBeVisible({
    timeout: 10_000,
  });

  expect(consoleErrors).toEqual([]);
  await page.close();
});
