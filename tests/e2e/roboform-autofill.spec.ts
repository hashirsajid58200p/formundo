import { createServer, type Server } from 'node:http';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { chromium, expect, test, type BrowserContext } from '@playwright/test';

const EXTENSION_PATH = resolve(process.cwd(), '.output/chrome-mv3');

const ROBOFORM_PAGE_HTML = `<!doctype html>
<html>
<head><title>RoboForm Filling Test — All Fields</title></head>
<body>
  <form class="container">
    <input type="hidden" name="_form_type" value="MAIN">
    <div class="row">
      <div class="col-md-5">
        <div class="row"><div class="col-xs-6 text-right">Title</div><div class="col-xs-6"><input type="text" size="20" name="01___title" value=""></div></div>
        <div class="row"><div class="col-xs-6 text-right">First Name</div><div class="col-xs-6"><input type="text" size="20" name="02frstname" value=""></div></div>
        <div class="row"><div class="col-xs-6 text-right">Middle Initial</div><div class="col-xs-6"><input type="text" size="20" name="03middle_i" value=""></div></div>
        <div class="row"><div class="col-xs-6 text-right">Last Name</div><div class="col-xs-6"><input type="text" size="20" name="04lastname" value=""></div></div>
        <div class="row"><div class="col-xs-6 text-right">Full Name</div><div class="col-xs-6"><input type="text" size="20" name="04fullname" value=""></div></div>
        <div class="row"><div class="col-xs-6 text-right">Company</div><div class="col-xs-6"><input type="text" size="20" name="05_company" value=""></div></div>
        <div class="row"><div class="col-xs-6 text-right">Position</div><div class="col-xs-6"><input type="text" size="20" name="06position" value=""></div></div>
        <div class="row"><div class="col-xs-6 text-right">Address Line 1</div><div class="col-xs-6"><input type="text" size="20" name="10address1" value=""></div></div>
        <div class="row"><div class="col-xs-6 text-right">City</div><div class="col-xs-6"><input type="text" size="20" name="13adr_city" value=""></div></div>
        <div class="row"><div class="col-xs-6 text-right">State / Province</div><div class="col-xs-6"><input type="text" size="20" name="14adrstate" value=""></div></div>
        <div class="row"><div class="col-xs-6 text-right">Country</div><div class="col-xs-6"><input type="text" size="20" name="15_country" value=""></div></div>
        <div class="row"><div class="col-xs-6 text-right">Zip</div><div class="col-xs-6"><input type="text" size="20" name="16addr_zip" value=""></div></div>
        <div class="row"><div class="col-xs-6 text-right">Home Phone</div><div class="col-xs-6"><input type="text" size="20" name="20homephon" value=""></div></div>
        <div class="row"><div class="col-xs-6 text-right">Work Telephone</div><div class="col-xs-6"><input type="text" size="20" name="21workphon" value=""></div></div>
        <div class="row"><div class="col-xs-6 text-right">Fax</div><div class="col-xs-6"><input type="text" size="20" name="22faxphone" value=""></div></div>
        <div class="row"><div class="col-xs-6 text-right">Cell Phone</div><div class="col-xs-6"><input type="text" size="20" name="23cellphon" value=""></div></div>
        <div class="row"><div class="col-xs-6 text-right">E-mail</div><div class="col-xs-6"><input type="text" size="20" name="24emailadr" value=""></div></div>
        <div class="row"><div class="col-xs-6 text-right">Web Site</div><div class="col-xs-6"><input type="text" size="20" name="25web_site" value=""></div></div>
      </div>
      <div class="col-md-5">
        <div class="row"><div class="col-xs-6 text-right">Password</div><div class="col-xs-6"><input type="password" size="20" name="31password" value=""></div></div>
        <div class="row"><div class="col-xs-6 text-right">Credit Card Number</div><div class="col-xs-6"><input type="text" size="20" name="41ccnumber" value=""></div></div>
        <div class="row">
          <div class="col-xs-6 text-right">Card Expiration Date</div>
          <div class="col-xs-6">
            <select name="42ccexp_mm"><option value="1">01</option><option value="8">08</option><option value="12">12</option></select>
            <select name="43ccexp_yy"><option value="2024">2024</option><option value="2025">2025</option><option value="2026">2026</option></select>
          </div>
        </div>
        <div class="row"><div class="col-xs-6 text-right">Card User Name</div><div class="col-xs-6"><input type="text" size="20" name="44cc_uname" value=""></div></div>
        <div class="row"><div class="col-xs-6 text-right">Card Customer Service Phone</div><div class="col-xs-6"><input type="text" size="20" name="46cccstsvc" value=""></div></div>
        <div class="row"><div class="col-xs-6 text-right">Social Security Number</div><div class="col-xs-6"><input type="text" size="20" name="61pers_ssn" value=""></div></div>
        <div class="row">
          <div class="col-xs-6 text-right">Date Of Birth</div>
          <div class="col-xs-6">
            <select name="66mm">
              <option value="0">Month</option>
              <option value="1">Jan</option><option value="2">Feb</option><option value="3">Mar</option>
              <option value="4">Apr</option><option value="5">May</option><option value="6">Jun</option>
              <option value="7">Jul</option><option value="8">Aug</option><option value="9">Sep</option>
              <option value="10">Oct</option><option value="11">Nov</option><option value="12">Dec</option>
            </select>
            <select name="67dd">
              <option value="0">Day</option>
              ${Array.from({ length: 31 }, (_, i) => `<option value="${i + 1}">${String(i + 1).padStart(2, '0')}</option>`).join('')}
            </select>
            <select name="68yy">
              <option value="0">Year</option>
              ${Array.from({ length: 111 }, (_, i) => `<option value="${1920 + i}">${1920 + i}</option>`).join('')}
            </select>
          </div>
        </div>
      </div>
    </div>
  </form>
</body>
</html>`;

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
  server = createServer((_req, res) => {
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
    res.end(ROBOFORM_PAGE_HTML);
  });
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', () => r()));
  const addr = server.address();
  const port = typeof addr === 'object' && addr ? addr.port : 0;
  baseUrl = `http://127.0.0.1:${port}`;

  userDataDir = mkdtempSync(join(tmpdir(), 'formundo-roboform-e2e-'));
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

test('Live Chromium E2E: Autofill Engine v2 fills RoboForm accurately with zero leaks into Fax or Card fields', async () => {
  await sendRuntimeMessage({ type: 'CLEAR_ALL' });
  await sendRuntimeMessage({
    type: 'UPDATE_CONFIG',
    patch: { dataConsentAccepted: true },
  });

  // Seed personal profile + optional manual city/company via background API
  const seedFields = [
    { fieldKey: 'fullName', label: 'Full Name', category: 'identity', value: 'Hashir Sajid' },
    { fieldKey: 'dateOfBirth', label: 'Date of Birth', category: 'identity', value: '2005-08-26' },
    { fieldKey: 'phone', label: 'Phone', category: 'contact', value: '+923285993843' },
    { fieldKey: 'email', label: 'Email', category: 'contact', value: 'hs58200p@gmail.com' },
    { fieldKey: 'website', label: 'Website / Portfolio', category: 'links', value: 'https://hashirsajid.com' },
    { fieldKey: 'city', label: 'City', category: 'location', value: 'Lahore' },
    { fieldKey: 'company', label: 'Company', category: 'work', value: 'FormUndo Labs' },
  ];

  for (const f of seedFields) {
    const saveRes = await sendRuntimeMessage<{ ok: boolean }>({
      type: 'SAVE_PROFILE_FIELD',
      fieldKey: f.fieldKey,
      category: f.category,
      isCustom: false,
      payload: {
        label: f.label,
        tokens: [],
        values: [{ value: f.value, updatedAt: Date.now(), useCount: 1 }],
      },
    });
    expect(saveRes.ok).toBe(true);
  }

  const page = await context.newPage();
  await page.goto(`${baseUrl}/filling-test-all-fields`);
  await page.waitForTimeout(500);

  // Trigger profile autofill from extension context (simulating trusted Popup "Autofill" button click)
  const optPage = await context.newPage();
  await optPage.goto(`chrome-extension://${extensionId}/options.html`);
  const fillResult = await optPage.evaluate(async (targetUrl) => {
    const ext = (globalThis as unknown as {
      chrome: {
        tabs: {
          query: (q: unknown) => Promise<Array<{ id?: number; url?: string }>>;
          sendMessage: (id: number, m: unknown) => Promise<unknown>;
        };
        runtime: { sendMessage: (m: unknown) => Promise<{ ok: boolean; fields?: unknown[] }> };
      };
    }).chrome;
    const tabs = await ext.tabs.query({});
    let targetId: number | null = null;
    for (const t of tabs) {
      if (typeof t.id !== 'number') continue;
      try {
        const ping = (await ext.tabs.sendMessage(t.id, { type: 'PING_CONTENT' })) as {
          ok?: boolean;
          canonicalUrl?: string;
        };
        if (ping?.ok && ping.canonicalUrl?.startsWith(targetUrl)) {
          targetId = t.id;
          break;
        }
      } catch {
        // Non-content tab (options.html, about:blank, etc.)
      }
    }
    if (targetId === null) throw new Error('Target RoboForm tab not found');
    const profileRes = await ext.runtime.sendMessage({ type: 'GET_PROFILE' });
    return ext.tabs.sendMessage(targetId, {
      type: 'AUTOFILL_PROFILE',
      fields: profileRes.fields ?? [],
    });
  }, baseUrl);
  await optPage.close();

  expect((fillResult as { ok?: boolean; filledCount?: number })?.ok).toBe(true);
  expect((fillResult as { filledCount?: number })?.filledCount).toBeGreaterThanOrEqual(10);

  // Verify EVERY field on the live rendered page
  expect(await page.locator('[name="02frstname"]').inputValue()).toBe('Hashir');
  expect(await page.locator('[name="04lastname"]').inputValue()).toBe('Sajid');
  expect(await page.locator('[name="04fullname"]').inputValue()).toBe('Hashir Sajid');
  expect(await page.locator('[name="05_company"]').inputValue()).toBe('FormUndo Labs');
  expect(await page.locator('[name="13adr_city"]').inputValue()).toBe('Lahore');
  expect(await page.locator('[name="23cellphon"]').inputValue()).toBe('+923285993843');
  expect(await page.locator('[name="24emailadr"]').inputValue()).toBe('hs58200p@gmail.com');
  expect(await page.locator('[name="25web_site"]').inputValue()).toBe('https://hashirsajid.com');
  expect(await page.locator('[name="66mm"]').inputValue()).toBe('8');
  expect(await page.locator('[name="67dd"]').inputValue()).toBe('26');
  expect(await page.locator('[name="68yy"]').inputValue()).toBe('2005');

  // Verify ZERO leaks into Home/Work/Fax/Card/Password/SSN
  expect(await page.locator('[name="20homephon"]').inputValue()).toBe('');
  expect(await page.locator('[name="21workphon"]').inputValue()).toBe('');
  expect(await page.locator('[name="22faxphone"]').inputValue()).toBe('');
  expect(await page.locator('[name="31password"]').inputValue()).toBe('');
  expect(await page.locator('[name="41ccnumber"]').inputValue()).toBe('');
  expect(await page.locator('[name="42ccexp_mm"]').inputValue()).toBe('1');
  expect(await page.locator('[name="43ccexp_yy"]').inputValue()).toBe('2024');
  expect(await page.locator('[name="44cc_uname"]').inputValue()).toBe('');
  expect(await page.locator('[name="46cccstsvc"]').inputValue()).toBe('');
  expect(await page.locator('[name="61pers_ssn"]').inputValue()).toBe('');

  await page.close();
});
