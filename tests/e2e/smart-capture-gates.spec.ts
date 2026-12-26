import { createServer, type Server } from 'node:http';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { chromium, expect, test, type BrowserContext } from '@playwright/test';

const EXTENSION_PATH = resolve(process.cwd(), '.output/chrome-mv3');

const FIXTURES: Record<string, string> = {
  '/chat-and-search': `<!doctype html>
    <html><head><title>Docs & Assistant</title></head><body>
      <header>
        <label for="s">Search docs</label>
        <input id="s" type="text" placeholder="Search..." data-testid="plain-search" />
      </header>
      <main>
        <div class="ai-box">
          <textarea id="ai" placeholder="Ask AI anything..." data-testid="ai-prompt"></textarea>
          <button type="button">Send</button>
        </div>
        <div class="enter-chat">
          <textarea id="enter-box" name="chat_entry" data-testid="enter-box"></textarea>
          <button type="button">Send</button>
        </div>
      </main>
      <script>
        const eb = document.getElementById('enter-box');
        eb.addEventListener('keydown', (e) => {
          if (e.key === 'Enter' && !e.shiftKey) {
            e.preventDefault();
            eb.value = '';
            eb.dispatchEvent(new Event('input', { bubbles: true }));
          }
        });
      </script>
    </body></html>`,
  '/otp-and-cnic': `<!doctype html>
    <html><head><title>Step 2: Identity Verification</title></head><body>
      <main>
        <h2>Verify your email to continue</h2>
        <p>Please enter the code sent to your inbox below.</p>
        <form>
          <label for="vcode">Enter the code sent to your email</label>
          <input id="vcode" name="email_challenge" data-testid="otp-email-trap" />
          <label for="cnic">CNIC Number</label>
          <input id="cnic" name="cnic_no" data-testid="cnic-input" />
          <label for="cc">Card number</label>
          <input id="cc" name="card" autocomplete="cc-number" data-testid="cc-input" />
          <button type="submit">Verify</button>
        </form>
      </main>
    </body></html>`,
  '/real-application': `<!doctype html>
    <html><head><title>Apply — Engineering Role</title></head><body>
      <form id="app-form">
        <label for="fname">First Name</label>
        <input id="fname" name="first_name" autocomplete="given-name" data-testid="app-first" />
        <label for="email">Email</label>
        <input id="email" name="email" type="email" autocomplete="email" data-testid="app-email" />
        <label for="why">Why do you want to join our engineering team?</label>
        <textarea id="why" name="why_join" data-testid="app-why"></textarea>
        <label for="short">Why</label>
        <textarea id="short" name="why_short" data-testid="app-short"></textarea>
        <button type="submit">Submit Application</button>
      </form>
    </body></html>`,
};

let server: Server;
let baseUrl: string;
let context: BrowserContext;
let userDataDir: string;
let extensionId: string;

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

test.beforeAll(async () => {
  server = createServer((req, res) => {
    const path = (req.url ?? '/').split('?')[0] ?? '/';
    const html = FIXTURES[path] ?? '<!doctype html><html><body>OK</body></html>';
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
    res.end(html);
  });
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', () => r()));
  const addr = server.address();
  const port = typeof addr === 'object' && addr ? addr.port : 0;
  baseUrl = `http://127.0.0.1:${port}`;

  userDataDir = mkdtempSync(join(tmpdir(), 'formundo-smart-gates-'));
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
  if (!sw) sw = await context.waitForEvent('serviceworker', { timeout: 15_000 });
  extensionId = new URL(sw.url()).hostname;
});

test.afterAll(async () => {
  await context?.close();
  server?.close();
  if (userDataDir) rmSync(userDataDir, { recursive: true, force: true });
});

test('Phase G live Chromium: zero data collection before user agrees in-extension; capture activates after agreement', async () => {
  await sendRuntimeMessage({ type: 'CLEAR_ALL' });
  await sendRuntimeMessage({
    type: 'UPDATE_CONFIG',
    patch: { dataConsentAccepted: false },
  });

  // 1. Before consent: typing & submitting a real application form must save 0 drafts and 0 pending items
  const preConsentPage = await context.newPage();
  await preConsentPage.goto(`${baseUrl}/real-application`);
  await preConsentPage.getByTestId('app-first').fill('Tariq');
  await preConsentPage.getByTestId('app-email').fill('tariq.dev@example.com');
  await preConsentPage.getByTestId('app-why').fill(
    'This long application answer must NOT be saved before the user accepts the data disclosure.'
  );
  await preConsentPage.getByTestId('app-why').blur();
  await preConsentPage.waitForTimeout(1500);
  await preConsentPage.locator('button[type="submit"]').click();
  await preConsentPage.waitForTimeout(600);
  await preConsentPage.close();

  const preSessions = await sendRuntimeMessage<{ ok: boolean; sessions?: unknown[] }>({
    type: 'LIST_SESSIONS',
  });
  expect(preSessions.sessions ?? []).toHaveLength(0);
  const prePending = await sendRuntimeMessage<{ ok: boolean; pending?: unknown[] }>({
    type: 'GET_PENDING_REVIEWS',
  });
  expect(prePending.pending ?? []).toHaveLength(0);

  // 2. Open Options, verify Data Handling disclosure card is shown, and click "I agree — enable FormUndo"
  const optionsPage = await context.newPage();
  await optionsPage.goto(`chrome-extension://${extensionId}/options.html`);
  await expect(optionsPage.getByTestId('dv-data-consent-card')).toBeVisible({ timeout: 10_000 });
  await optionsPage.getByTestId('dv-accept-consent-btn').click();
  await expect(optionsPage.getByTestId('dv-data-consent-card')).toBeHidden({ timeout: 10_000 });
  await optionsPage.close();

  // 3. After consent: real application form now saves long draft cleanly
  const postConsentPage = await context.newPage();
  await postConsentPage.goto(`${baseUrl}/real-application`);
  const acceptedAnswer =
    'After reviewing the disclosure and agreeing, FormUndo saves this long application answer safely.';
  await postConsentPage.getByTestId('app-why').fill(acceptedAnswer);
  await postConsentPage.waitForTimeout(1600);
  await postConsentPage.close();

  const postDrafts = await sendRuntimeMessage<{
    ok: boolean;
    form?: { fields: Array<{ payload: { value: string } }> } | null;
  }>({
    type: 'GET_PAGE_DRAFTS',
    canonicalUrl: `${baseUrl}/real-application`,
  });
  expect(postDrafts.form?.fields).toHaveLength(1);
  expect(postDrafts.form?.fields[0]?.payload.value).toBe(acceptedAnswer);
});

test('Phase C live Chromium: zero writes on chat, search, Enter-clear, OTP, CNIC, and payment; long application draft saves cleanly', async () => {
  await sendRuntimeMessage({ type: 'CLEAR_ALL' });
  await sendRuntimeMessage({
    type: 'UPDATE_CONFIG',
    patch: { dataConsentAccepted: true },
  });

  // 1. Chat, search, and Enter-to-clear box -> 0 drafts saved
  const chatPage = await context.newPage();
  await chatPage.goto(`${baseUrl}/chat-and-search`);
  await chatPage.getByTestId('plain-search').fill('how to configure browser extension permissions');
  await chatPage.getByTestId('ai-prompt').fill(
    'Explain how MV3 content scripts remain isolated from the page world in Chromium.'
  );
  await chatPage.getByTestId('enter-box').fill(
    'Sending a long chat message that clears right when Enter is pressed in the widget.'
  );
  await chatPage.getByTestId('enter-box').press('Enter');
  await chatPage.waitForTimeout(1600);
  await chatPage.close();

  // 2. OTP, CNIC, and CC -> 0 drafts saved AND 0 pending profile items queued
  const otpPage = await context.newPage();
  await otpPage.goto(`${baseUrl}/otp-and-cnic`);
  await otpPage.getByTestId('otp-email-trap').fill('482913');
  await otpPage.getByTestId('cnic-input').fill('35202-0000000-1');
  await otpPage.getByTestId('cc-input').fill('4000 0000 0000 0002');
  await otpPage.waitForTimeout(1600);
  await otpPage.close();

  const sessionsAfterBlocked = await sendRuntimeMessage<{
    ok: boolean;
    sessions?: Array<{ canonicalUrl: string }>;
  }>({ type: 'LIST_SESSIONS' });
  expect(sessionsAfterBlocked.ok).toBe(true);
  expect(sessionsAfterBlocked.sessions ?? []).toHaveLength(0);

  const pendingAfterBlocked = await sendRuntimeMessage<{
    ok: boolean;
    pending?: unknown[];
  }>({ type: 'GET_PENDING_REVIEWS' });
  expect(pendingAfterBlocked.ok).toBe(true);
  expect(pendingAfterBlocked.pending ?? []).toHaveLength(0);

  // 3. Real application form: >=30-char long answer saves as draft; <30-char textarea and short <input> do not save as drafts
  const appPage = await context.newPage();
  await appPage.goto(`${baseUrl}/real-application`);
  const longAnswer =
    'I have built browser extensions and reliable local-first web applications for five years.';
  await appPage.getByTestId('app-first').fill('Maya');
  await appPage.getByTestId('app-email').fill('maya.lin@example.com');
  await appPage.getByTestId('app-short').fill('Too short answer');
  await appPage.getByTestId('app-why').fill(longAnswer);
  await appPage.waitForTimeout(1600);

  const pageDrafts = await sendRuntimeMessage<{
    ok: boolean;
    form?: { fields: Array<{ payload: { value: string; name: string } }> } | null;
  }>({
    type: 'GET_PAGE_DRAFTS',
    canonicalUrl: `${baseUrl}/real-application`,
  });
  expect(pageDrafts.ok).toBe(true);
  expect(pageDrafts.form?.fields).toHaveLength(1);
  expect(pageDrafts.form?.fields[0]?.payload.value).toBe(longAnswer);
  await appPage.close();

  // 4. Popup "Always help on this site" NEVER overrides Gate 3 secrets/OTP/CNIC
  await sendRuntimeMessage({ type: 'ADD_ALLOWED_DOMAIN', domain: '127.0.0.1' });
  const otpPage2 = await context.newPage();
  await otpPage2.goto(`${baseUrl}/otp-and-cnic`);
  await otpPage2.getByTestId('otp-email-trap').fill('991122');
  await otpPage2.getByTestId('cnic-input').fill('35202-0000000-9');
  await otpPage2.waitForTimeout(1600);
  await otpPage2.close();

  const otpDrafts = await sendRuntimeMessage<{
    ok: boolean;
    form?: { fields: unknown[] } | null;
  }>({
    type: 'GET_PAGE_DRAFTS',
    canonicalUrl: `${baseUrl}/otp-and-cnic`,
  });
  expect(otpDrafts.form).toBeNull();
});

test('Phase F live Chromium: Why was this saved? + Wrong field controls in Options and quiet focus on chat/search', async () => {
  await sendRuntimeMessage({ type: 'CLEAR_ALL' });
  await sendRuntimeMessage({ type: 'REMOVE_ALLOWED_DOMAIN', domain: '127.0.0.1' });

  // 1. Real application form: fill profile fields + long answer, blur & submit
  const appPage = await context.newPage();
  await appPage.goto(`${baseUrl}/real-application`);
  const longAnswer =
    'I enjoy shipping reliable, privacy-first browser tools that stay quiet until genuinely helpful.';
  await appPage.getByTestId('app-first').fill('Nadia');
  await appPage.getByTestId('app-email').fill('nadia.khan@example.com');
  await appPage.getByTestId('app-why').fill(longAnswer);
  await appPage.getByTestId('app-why').blur();
  await appPage.waitForTimeout(1600);
  await appPage.locator('button[type="submit"]').click();
  await appPage.waitForTimeout(800);
  await appPage.close();

  // 2. Verify Options page renders "Why was this saved?" and working "Wrong field" actions
  const optionsPage = await context.newPage();
  await optionsPage.goto(`chrome-extension://${extensionId}/options.html`);
  await optionsPage.waitForLoadState('networkidle');

  // Pending review section on Profile/Overview or Drafts
  const profileTab = optionsPage.getByRole('button', { name: /Profile/i }).first();
  if (await profileTab.isVisible()) {
    await profileTab.click();
  }
  await expect(optionsPage.locator('text=Why was this saved?').first()).toBeVisible({
    timeout: 10_000,
  });

  // Click "Wrong field" on the first pending review item and verify count decreases
  const pendingBefore = await sendRuntimeMessage<{ ok: boolean; pending?: unknown[] }>({
    type: 'GET_PENDING_REVIEWS',
  });
  const pendingCountBefore = (pendingBefore.pending ?? []).length;
  expect(pendingCountBefore).toBeGreaterThanOrEqual(1);

  await optionsPage.getByRole('button', { name: 'Wrong field' }).first().click();
  await optionsPage.waitForTimeout(500);

  const pendingAfter = await sendRuntimeMessage<{ ok: boolean; pending?: unknown[] }>({
    type: 'GET_PENDING_REVIEWS',
  });
  expect((pendingAfter.pending ?? []).length).toBeLessThan(pendingCountBefore);

  // Switch to Drafts tab, open the saved draft, verify "Why was this saved?" and click "Wrong field"
  const draftsTab = optionsPage.getByRole('button', { name: /Drafts/i }).first();
  await draftsTab.click();
  await optionsPage.waitForTimeout(400);
  const draftItemBtn = optionsPage.locator('button', { hasText: /Apply — Engineering Role|real-application/i }).first();
  if (await draftItemBtn.isVisible()) {
    await draftItemBtn.click();
    await optionsPage.waitForTimeout(300);
  }
  await expect(optionsPage.locator('text=Why was this saved?').first()).toBeVisible({
    timeout: 10_000,
  });
  await optionsPage.getByRole('button', { name: 'Wrong field' }).first().click();
  await optionsPage.waitForTimeout(600);

  // Confirm draft was removed and the field was added to customFieldPatterns
  const draftsAfterWrong = await sendRuntimeMessage<{
    ok: boolean;
    form?: { fields: unknown[] } | null;
  }>({
    type: 'GET_PAGE_DRAFTS',
    canonicalUrl: `${baseUrl}/real-application`,
  });
  expect(draftsAfterWrong.form).toBeNull();
  const configAfter = await sendRuntimeMessage<{
    ok: boolean;
    config?: { exclusions: { customFieldPatterns: string[] } };
  }>({ type: 'GET_CONFIG' });
  expect(configAfter.config?.exclusions.customFieldPatterns.length ?? 0).toBeGreaterThanOrEqual(1);
  await optionsPage.close();

  // 3. Quiet interface on chat/search: focusing a search or AI chat box must mount 0 visible UI hosts
  const chatPage = await context.newPage();
  await chatPage.goto(`${baseUrl}/chat-and-search`);
  await chatPage.getByTestId('plain-search').focus();
  await chatPage.waitForTimeout(300);
  await chatPage.getByTestId('ai-prompt').focus();
  await chatPage.waitForTimeout(300);
  const visibleOverlayHosts = await chatPage.evaluate(() => {
    return Array.from(document.querySelectorAll('div')).filter((el) => {
      const style = window.getComputedStyle(el);
      return (
        style.zIndex === '2147483647' &&
        style.position === 'fixed' &&
        el.getBoundingClientRect().width > 0
      );
    }).length;
  });
  expect(visibleOverlayHosts).toBe(0);
  await chatPage.close();
});
