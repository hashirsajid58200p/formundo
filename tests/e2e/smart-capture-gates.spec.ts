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

test('Phase C live Chromium: zero writes on chat, search, Enter-clear, OTP, CNIC, and payment; long application draft saves cleanly', async () => {
  await sendRuntimeMessage({ type: 'CLEAR_ALL' });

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
