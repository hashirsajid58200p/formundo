import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { chromium, expect, test, type BrowserContext } from '@playwright/test';

const EXTENSION_PATH = path.resolve(process.cwd(), '.output/chrome-mv3');

async function launchExtensionBrowser(): Promise<{
  context: BrowserContext;
  extensionId: string;
  userDataDir: string;
}> {
  const userDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'formundo-cloud-e2e-'));
  const context = await chromium.launchPersistentContext(userDataDir, {
    channel: 'chromium',
    headless: true,
    args: [
      `--disable-extensions-except=${EXTENSION_PATH}`,
      `--load-extension=${EXTENSION_PATH}`,
    ],
  });

  let [worker] = context.serviceWorkers();
  if (!worker) {
    worker = await context.waitForEvent('serviceworker', { timeout: 10000 });
  }
  const extensionId = new URL(worker.url()).host;
  return { context, extensionId, userDataDir };
}

test('Cloud Sync E2EE survives full browser wipe & reinstall and auto-restores profiles, drafts, and rules', async () => {
  // 1. Start a real local WebDAV + fixture server
  const storedFiles = new Map<string, string>();
  const server = http.createServer((req, res) => {
    const url = new URL(req.url ?? '/', 'http://127.0.0.1');

    if (url.pathname === '/demo-form') {
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
      res.end(`<!doctype html><html><head><title>Global Job Form</title></head><body>
        <form>
          <label for="f-name">Full Name</label><input id="f-name" name="fullName" />
          <label for="f-notes">Cover Note</label><textarea id="f-notes" name="coverNote"></textarea>
        </form>
      </body></html>`);
      return;
    }

    if (url.pathname.startsWith('/dav/')) {
      res.setHeader('Access-Control-Allow-Origin', '*');
      res.setHeader('Access-Control-Allow-Methods', 'GET, PUT, OPTIONS');
      res.setHeader('Access-Control-Allow-Headers', 'Authorization, Content-Type');
      if (req.method === 'OPTIONS') {
        res.writeHead(204);
        res.end();
        return;
      }

      const auth = req.headers.authorization || '';
      const expected = `Basic ${Buffer.from('jordan:cloud-app-pass').toString('base64')}`;
      if (auth !== expected) {
        res.writeHead(401, { 'Content-Type': 'text/plain' });
        res.end('Unauthorized');
        return;
      }

      if (req.method === 'GET') {
        const body = storedFiles.get(url.pathname);
        if (!body) {
          res.writeHead(404);
          res.end('Not Found');
        } else {
          res.writeHead(200, { 'Content-Type': 'application/json' });
          res.end(body);
        }
        return;
      }

      if (req.method === 'PUT') {
        const chunks: Buffer[] = [];
        req.on('data', (c: Buffer) => chunks.push(c));
        req.on('end', () => {
          storedFiles.set(url.pathname, Buffer.concat(chunks).toString('utf8'));
          res.writeHead(201);
          res.end('Created');
        });
        return;
      }
    }

    res.writeHead(404);
    res.end('Not found');
  });

  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
  const addr = server.address();
  const baseUrl = `http://127.0.0.1:${typeof addr === 'object' && addr ? addr.port : 0}`;
  const davFolderUrl = `${baseUrl}/dav/FormUndo`;

  let savedRecoveryKey = '';
  // --- BROWSER #1: Accept in-extension data disclosure, create drafts, multi-person profile, and upload E2EE backup ---
  const b1 = await launchExtensionBrowser();
  try {
    const opt1 = await b1.context.newPage();
    await opt1.goto(`chrome-extension://${b1.extensionId}/options.html`);
    const consentBtn = opt1.getByTestId('dv-accept-consent-btn');
    if (await consentBtn.isVisible({ timeout: 3000 }).catch(() => false)) {
      await consentBtn.click();
      await expect(opt1.getByTestId('dv-data-consent-card')).toBeHidden({ timeout: 5000 });
    }

    const formPage = await b1.context.newPage();
    await formPage.goto(`${baseUrl}/demo-form`);
    await formPage.locator('#f-name').fill('Jordan Taylor');
    await formPage.locator('#f-notes').fill('Building encrypted local-first browser recovery tools.');
    await formPage.waitForTimeout(1600);
    await formPage.close();
    await opt1.bringToFront();

    // Add a Profile field + a second person ("Work") + a blocked domain
    await opt1.getByRole('button', { name: /^Profile$/i }).click();
    await opt1.locator('input[placeholder*="profile name" i]').fill('Work');
    await opt1.getByRole('button', { name: /Add person/i }).click();
    await expect(opt1.getByRole('button', { name: /Work/i }).first()).toBeVisible({ timeout: 5000 });

    await opt1.getByRole('button', { name: /Add field/i }).click();
    await opt1.getByLabel('Field type').selectOption('email');
    await opt1.locator('input:not([placeholder*="profile name" i])').last().fill('jordan@acmelabs.io');
    await opt1.getByRole('button', { name: /^Save$|^Add$/i }).last().click();

    await opt1.getByRole('button', { name: /^Settings$/i }).click();
    await opt1.locator('input[placeholder="example.com"]').fill('private-bank.example');
    await opt1.getByRole('button', { name: /^Block$/i }).click();

    // Open Security tab, verify fixed Extension ID, plain onboarding copy, no client-ID paste box,
    // and Dropbox/WebDAV tucked under Advanced
    expect(b1.extensionId).toBe('ebnmlfhnibdcnghildoilmkaaaiaemca');
    await opt1.getByRole('button', { name: /^Security$/i }).click();
    await expect(opt1.getByTestId('dv-cloud-sync-panel')).toBeVisible();
    await expect(opt1.getByTestId('dv-cloud-storage-explainer')).toContainText('drive.appdata');
    await expect(opt1.getByTestId('dv-cloud-storage-explainer')).toContainText('not');
    await expect(opt1.getByPlaceholder('xxxx.apps.googleusercontent.com')).toHaveCount(0);

    await opt1.getByTestId('dv-cloud-advanced').locator('summary').click();
    await opt1.getByRole('tab', { name: 'WebDAV' }).click();
    await expect(opt1.getByTestId('dv-webdav-url')).toBeVisible();

    const connectRes1 = await opt1.evaluate(async (folderUrl: string) => {
      const rt = (
        globalThis as unknown as {
          chrome: { runtime: { sendMessage: (m: unknown) => Promise<unknown> } };
        }
      ).chrome.runtime;
      return await rt.sendMessage({
        type: 'CLOUD_CONNECT',
        connection: {
          provider: 'webdav',
          folderUrl,
          username: 'jordan',
          password: 'cloud-app-pass',
          accountLabel: 'jordan @ 127.0.0.1',
        },
      });
    }, davFolderUrl);
    expect(connectRes1).toMatchObject({ ok: true, remoteFound: false });

    // Reload Security tab -> UI shows Step 2 "Create Sync Passphrase" form
    await opt1.reload();
    await opt1.getByRole('button', { name: /^Security$/i }).click();
    await expect(opt1.getByTestId('dv-cloud-passphrase-form')).toBeVisible({ timeout: 5000 });
    await opt1.getByTestId('dv-cloud-passphrase').fill('MyStrongSyncPass2026!');
    await opt1.getByTestId('dv-cloud-passphrase-confirm').fill('MyStrongSyncPass2026!');
    await opt1.getByTestId('dv-cloud-complete-btn').click();

    await expect(opt1.getByTestId('dv-cloud-connected-box')).toBeVisible({ timeout: 8000 });
    await expect(opt1.getByTestId('dv-recovery-key-box')).toBeVisible({ timeout: 5000 });
    const recoveryKey = (await opt1.getByTestId('dv-recovery-key-value').innerText()).trim();
    expect(recoveryKey).toMatch(/^FU(?:-[0-9A-F]{4}){8}$/);
    savedRecoveryKey = recoveryKey;
    await opt1.close();
  } finally {
    // COMPLETELY WIPE BROWSER #1 (simulates deleting extension + deleting entire browser!)
    await b1.context.close();
    fs.rmSync(b1.userDataDir, { recursive: true, force: true });
  }

  // Verify cloud file exists and contains ZERO plaintext!
  const rawCloudFile = storedFiles.get('/dav/FormUndo/formundo-vault.enc.json');
  expect(rawCloudFile).toBeTruthy();
  expect(rawCloudFile).not.toContain('Jordan Taylor');
  expect(rawCloudFile).not.toContain('jordan@acmelabs.io');
  expect(rawCloudFile).not.toContain('private-bank.example');
  expect(rawCloudFile).not.toContain('encrypted local-first');

  // --- BROWSER #2: Brand-new fresh browser + fresh FormUndo install! ---
  const b2 = await launchExtensionBrowser();
  try {
    const opt2 = await b2.context.newPage();
    await opt2.goto(`chrome-extension://${b2.extensionId}/options.html`);

    // Confirm vault starts completely empty on fresh browser
    await expect(opt2.getByText('Global Job Form')).toBeHidden();

    // Connect same WebDAV account on brand-new browser -> must auto-detect existing encrypted backup!
    const connectRes2 = await opt2.evaluate(async (folderUrl: string) => {
      const rt = (
        globalThis as unknown as {
          chrome: { runtime: { sendMessage: (m: unknown) => Promise<unknown> } };
        }
      ).chrome.runtime;
      return await rt.sendMessage({
        type: 'CLOUD_CONNECT',
        connection: {
          provider: 'webdav',
          folderUrl,
          username: 'jordan',
          password: 'cloud-app-pass',
          accountLabel: 'jordan @ 127.0.0.1',
        },
      });
    }, davFolderUrl);
    expect(connectRes2).toMatchObject({ ok: true, remoteFound: true });

    await opt2.reload();
    await opt2.getByRole('button', { name: /^Security$/i }).click();

    // FormUndo MUST automatically detect the existing encrypted backup!
    await expect(opt2.getByTestId('dv-cloud-remote-found')).toBeVisible({ timeout: 5000 });
    await expect(opt2.getByTestId('dv-cloud-remote-found')).toContainText(
      'Existing encrypted backup found'
    );

    // Wrong passphrase must fail cleanly without restoring
    await opt2.getByTestId('dv-cloud-passphrase').fill('WrongPassphrase999');
    await opt2.getByTestId('dv-cloud-complete-btn').click();
    await expect(opt2.getByTestId('dv-cloud-sync-panel')).toContainText(
      /Incorrect sync passphrase/i,
      { timeout: 5000 }
    );

    // Correct passphrase -> restores ALL profiles, drafts, and blocked domains automatically!
    await opt2.getByTestId('dv-cloud-passphrase').fill('MyStrongSyncPass2026!');
    await opt2.getByTestId('dv-cloud-complete-btn').click();
    await expect(opt2.getByTestId('dv-cloud-connected-box')).toBeVisible({ timeout: 8000 });

    // Verify Drafts restored
    await opt2.getByRole('button', { name: /^Drafts$/i }).click();
    await expect(opt2.getByText('Global Job Form').first()).toBeVisible({ timeout: 5000 });

    // Verify Profiles restored (Personal + Work, zero duplicate Personal!)
    await opt2.getByRole('button', { name: /^Profile$/i }).click();
    await expect(opt2.getByText('jordan@acmelabs.io').first()).toBeVisible({ timeout: 5000 });
    await expect(opt2.getByText('Work').first()).toBeVisible();

    // Verify Excluded Sites restored
    await opt2.getByRole('button', { name: /^Settings$/i }).click();
    await expect(opt2.getByText('private-bank.example').first()).toBeVisible({ timeout: 5000 });

    // Verify deletion-safe sync: unblock private-bank.example, sync -> stays deleted (never resurrects!)
    await opt2.getByLabel('Remove private-bank.example').click();
    await opt2.getByRole('button', { name: /^Security$/i }).click();
    await opt2.getByTestId('dv-cloud-sync-now').click();
    await opt2.waitForTimeout(400);
    await opt2.getByRole('button', { name: /^Settings$/i }).click();
    await expect(opt2.getByText('private-bank.example')).toHaveCount(0);

    // Verify reconnect notice appears in toolbar popup when remote returns 401
    await opt2.evaluate(async (folderUrl: string) => {
      const rt = (
        globalThis as unknown as {
          chrome: { runtime: { sendMessage: (m: unknown) => Promise<unknown> } };
        }
      ).chrome.runtime;
      // Inject bad credentials by overwriting stored connection password, then trigger sync
      const st = (
        globalThis as unknown as {
          chrome: { storage: { local: { get: (k: string) => Promise<Record<string, any>>; set: (o: Record<string, any>) => Promise<void> } } };
        }
      ).chrome.storage.local;
      const raw = await st.get('formundo_cloud_sync_state');
      if (raw.formundo_cloud_sync_state) {
        raw.formundo_cloud_sync_state.connection.password = 'expired-wrong-password';
        raw.formundo_cloud_sync_state.connection.folderUrl = folderUrl;
        await st.set({ formundo_cloud_sync_state: raw.formundo_cloud_sync_state });
      }
      await rt.sendMessage({ type: 'CLOUD_SYNC_NOW' });
    }, davFolderUrl);

    const popup2 = await b2.context.newPage();
    await popup2.goto(`chrome-extension://${b2.extensionId}/popup.html`);
    await expect(popup2.getByTestId('popup-cloud-reconnect')).toBeVisible({ timeout: 3000 });
    await popup2.close();

    await opt2.close();
  } finally {
    await b2.context.close();
    fs.rmSync(b2.userDataDir, { recursive: true, force: true });
  }

  // --- BROWSER #3: Reinstall with FORGOTTEN passphrase -> restore via Recovery Key! ---
  const b3 = await launchExtensionBrowser();
  try {
    expect(b3.extensionId).toBe('ebnmlfhnibdcnghildoilmkaaaiaemca');
    const opt3 = await b3.context.newPage();
    await opt3.goto(`chrome-extension://${b3.extensionId}/options.html`);
    const connectRes3 = await opt3.evaluate(async (folderUrl: string) => {
      const rt = (
        globalThis as unknown as {
          chrome: { runtime: { sendMessage: (m: unknown) => Promise<unknown> } };
        }
      ).chrome.runtime;
      return await rt.sendMessage({
        type: 'CLOUD_CONNECT',
        connection: {
          provider: 'webdav',
          folderUrl,
          username: 'jordan',
          password: 'cloud-app-pass',
          accountLabel: 'jordan @ 127.0.0.1',
        },
      });
    }, davFolderUrl);
    expect(connectRes3).toMatchObject({ ok: true, remoteFound: true });

    await opt3.reload();
    await opt3.getByRole('button', { name: /^Security$/i }).click();
    await opt3.getByTestId('dv-cloud-passphrase').fill(savedRecoveryKey);
    await opt3.getByTestId('dv-cloud-complete-btn').click();
    await expect(opt3.getByTestId('dv-cloud-connected-box')).toBeVisible({ timeout: 8000 });

    await opt3.getByRole('button', { name: /^Profile$/i }).click();
    await expect(opt3.getByText('jordan@acmelabs.io').first()).toBeVisible({ timeout: 5000 });
    await opt3.close();
  } finally {
    await b3.context.close();
    fs.rmSync(b3.userDataDir, { recursive: true, force: true });
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
});
