import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { chromium } from '@playwright/test';

const EXTENSION_PATH = path.resolve(process.cwd(), '.output/chrome-mv3');
const OUT_JSON = process.argv[2] || path.resolve(os.tmpdir(), 'formundo-compat-30.json');

/**
 * 30 real public websites covering the 7 required platforms (Greenhouse, Lever, Workday,
 * LinkedIn, Indeed, Google Forms, Typeform) plus 23 real-world ATS, SaaS, dev, support,
 * and standard HTML forms.
 *
 * Honesty rule: Sites gated by login walls or anti-bot/CAPTCHA checks are NEVER bypassed —
 * they are recorded honestly as Auth/Bot-Gated.
 */
const SITES = [
  // Required 7 platforms from Phase 7 plan
  { name: 'Greenhouse', category: 'ATS / Job Board', url: 'https://job-boards.greenhouse.io/discord', followLinkPattern: /\/jobs\/\d+/ },
  { name: 'Lever', category: 'ATS / Job Board', url: 'https://jobs.lever.co/palantir', followLinkPattern: /jobs\.lever\.co\/palantir\/[a-f0-9-]+/, appendPath: '/apply' },
  { name: 'Workday', category: 'ATS / Job Board', url: 'https://nvidia.wd5.myworkdayjobs.com/NVIDIAExternalCareerSite' },
  { name: 'LinkedIn', category: 'Job Board / Social', url: 'https://www.linkedin.com/jobs' },
  { name: 'Indeed', category: 'Job Board', url: 'https://www.indeed.com/' },
  { name: 'Google Forms', category: 'Form Builder', url: 'https://docs.google.com/forms/u/0/' },
  { name: 'Typeform', category: 'Form Builder', url: 'https://www.typeform.com/contact/' },

  // Additional ATS & Form Builders
  { name: 'Greenhouse (Figma)', category: 'ATS / Job Board', url: 'https://job-boards.greenhouse.io/figma', followLinkPattern: /\/jobs\/\d+/ },
  { name: 'Lever (Netflix/Spotify/etc)', category: 'ATS / Job Board', url: 'https://jobs.lever.co/spotify', followLinkPattern: /jobs\.lever\.co\/spotify\/[a-f0-9-]+/, appendPath: '/apply' },
  { name: 'Ashby', category: 'ATS / Job Board', url: 'https://jobs.ashbyhq.com/linear', followLinkPattern: /\/linear\/[a-f0-9-]+/, appendPath: '/application' },
  { name: 'Jotform', category: 'Form Builder', url: 'https://www.jotform.com/contact/' },

  // SaaS & Developer Contact / Sales Forms
  { name: 'Supabase', category: 'Dev / SaaS Form', url: 'https://supabase.com/contact/sales' },
  { name: 'PostHog', category: 'Dev / SaaS Form', url: 'https://posthog.com/talk-to-a-human' },
  { name: 'Resend', category: 'Dev / SaaS Form', url: 'https://resend.com/contact' },
  { name: 'Vercel', category: 'Dev / SaaS Form', url: 'https://vercel.com/contact/sales' },
  { name: 'Stripe', category: 'Payments / SaaS Form', url: 'https://stripe.com/contact/sales' },
  { name: 'Figma', category: 'Design / SaaS Form', url: 'https://www.figma.com/contact/' },
  { name: 'Notion', category: 'Productivity / SaaS Form', url: 'https://www.notion.com/contact-sales' },
  { name: 'Slack', category: 'Collaboration / SaaS Form', url: 'https://slack.com/contact-sales' },
  { name: 'Zendesk', category: 'Support / SaaS Form', url: 'https://www.zendesk.com/contact/' },
  { name: 'Intercom', category: 'Support / SaaS Form', url: 'https://www.intercom.com/contact-sales' },
  { name: 'Cloudflare', category: 'Infra / SaaS Form', url: 'https://www.cloudflare.com/plans/enterprise/contact/' },
  { name: 'PlanetScale', category: 'Dev / SaaS Form', url: 'https://planetscale.com/contact' },
  { name: 'Sentry', category: 'Observability / SaaS Form', url: 'https://sentry.io/contact/' },
  { name: 'Fly.io / Clerk', category: 'Dev / SaaS Form', url: 'https://clerk.com/contact/sales' },
  { name: 'Retool', category: 'Dev / SaaS Form', url: 'https://retool.com/demo' },
  { name: 'Twilio', category: 'API / SaaS Form', url: 'https://www.twilio.com/en-us/help/sales' },
  { name: 'MongoDB', category: 'Database / SaaS Form', url: 'https://www.mongodb.com/company/contact' },
  { name: 'HTTPBin Forms', category: 'Baseline HTML', url: 'https://httpbin.org/forms/post' },
  { name: 'W3Schools HTML Forms', category: 'Baseline HTML', url: 'https://www.w3schools.com/html/html_forms.asp' },
];

function getAttr(node, name) {
  const attrs = node.attributes || [];
  for (let i = 0; i < attrs.length; i += 2) {
    if (attrs[i] === name) return attrs[i + 1];
  }
  return undefined;
}

function walkNodes(node, visit) {
  visit(node);
  for (const sr of node.shadowRoots || []) walkNodes(sr, visit);
  for (const child of node.children || []) walkNodes(child, visit);
  if (node.contentDocument) walkNodes(node.contentDocument, visit);
}

async function queryClosedOverlay(page, predicate) {
  const client = await page.context().newCDPSession(page);
  try {
    await client.send('DOM.enable');
    const { root } = await client.send('DOM.getDocument', { depth: -1, pierce: true });
    const shadowRoots = [];
    walkNodes(root, (n) => {
      if (getAttr(n, 'data-formundo-ui') === 'true' && n.shadowRoots?.length) {
        shadowRoots.push(n.shadowRoots[0]);
      }
    });
    for (const sr of shadowRoots) {
      let target = null;
      walkNodes(sr, (n) => {
        if (!target && predicate(n)) target = n;
      });
      if (!target) continue;
      const { model } = await client
        .send('DOM.getBoxModel', { backendNodeId: target.backendNodeId })
        .catch(() => ({ model: null }));
      if (!model?.border || model.width <= 0 || model.height <= 0) continue;
      const q = model.border;
      const xs = [q[0], q[2], q[4], q[6]];
      const ys = [q[1], q[3], q[5], q[7]];
      const minX = Math.min(...xs);
      const maxX = Math.max(...xs);
      const minY = Math.min(...ys);
      const maxY = Math.max(...ys);
      return { x: (minX + maxX) / 2, y: (minY + maxY) / 2, width: maxX - minX, height: maxY - minY };
    }
    return null;
  } catch {
    return null;
  } finally {
    await client.detach().catch(() => {});
  }
}

async function detectGateOrCaptcha(page) {
  try {
    const info = await page.evaluate(() => {
      const title = (document.title || '').toLowerCase();
      const body = (document.body?.innerText || '').slice(0, 2000).toLowerCase();
      const url = location.href.toLowerCase();
      const hasTurnstile = Boolean(
        document.querySelector('iframe[src*="challenges.cloudflare.com"], .cf-turnstile, #challenge-running')
      );
      const hasCaptchaGate =
        hasTurnstile ||
        /just a moment|verify you are human|are you a robot|security verification|access denied|attention required|additional verification required/i.test(
          `${title} ${body}`
        );
      const isLoginWall =
        /accounts\.google\.com|\/login|\/signin|\/authwall|authwall/i.test(url) &&
        Boolean(document.querySelector('input[type="password"], input[type="email"]'));
      return { hasCaptchaGate, isLoginWall, title: document.title };
    });
    if (info.hasCaptchaGate) return `Anti-bot / CAPTCHA gate ("${info.title}")`;
    if (info.isLoginWall) return `Login wall ("${info.title}")`;
    return null;
  } catch {
    return null;
  }
}

async function findVisibleTextField(page) {
  for (const frame of page.frames()) {
    try {
      const candidates = frame.locator(
        'input:not([type="hidden"]):not([type="password"]):not([type="search"]):not([type="checkbox"]):not([type="radio"]):not([type="submit"]):not([type="button"]):not([type="file"]):not([disabled]):not([readonly]), textarea:not([disabled]):not([readonly])'
      );
      const count = await candidates.count();
      for (let i = 0; i < Math.min(count, 25); i += 1) {
        const loc = candidates.nth(i);
        const visible = await loc.isVisible().catch(() => false);
        if (!visible) continue;
        const meta = await loc
          .evaluate((el) => {
            const rect = el.getBoundingClientRect();
            const type = (el.getAttribute('type') || el.tagName).toLowerCase();
            const name = (el.getAttribute('name') || el.id || '').toLowerCase();
            const ph = (el.getAttribute('placeholder') || '').toLowerCase();
            const aria = (el.getAttribute('aria-label') || '').toLowerCase();
            const role = (el.getAttribute('role') || '').toLowerCase();
            const signal = `${name} ${ph} ${aria}`;
            const isSearch =
              type === 'search' ||
              role === 'searchbox' ||
              /\b(search|query|keyword|filter|find)\b/.test(signal);
            const isSensitive =
              /\b(password|passwd|otp|code|ssn|card|cvv|pin|secret|token)\b/.test(signal);
            const isIgnored =
              el.hasAttribute('data-1p-ignore') ||
              el.hasAttribute('data-lpignore') ||
              el.hasAttribute('data-bwignore');
            return {
              width: rect.width,
              height: rect.height,
              type,
              name,
              initialVal: el.value || '',
              isSearch,
              isSensitive,
              isIgnored,
              tag: el.tagName.toLowerCase(),
            };
          })
          .catch(() => null);
        if (!meta || meta.width < 40 || meta.height < 14 || meta.isSearch || meta.isSensitive || meta.isIgnored) {
          continue;
        }
        return { frame, locator: loc, meta, isIframe: frame !== page.mainFrame() };
      }
    } catch {
      // Skip detached or inaccessible frame
    }
  }
  return null;
}

async function main() {
  const userDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'formundo-compat30-'));
  const context = await chromium.launchPersistentContext(userDataDir, {
    channel: 'chromium',
    headless: true,
    viewport: { width: 1366, height: 900 },
    args: [
      `--disable-extensions-except=${EXTENSION_PATH}`,
      `--load-extension=${EXTENSION_PATH}`,
    ],
  });

  const results = [];
  const logEntry = (entry) => {
    results.push(entry);
    console.log(
      `[${String(results.length).padStart(2, ' ')}/${SITES.length}] ${entry.name.padEnd(25)} | ${entry.status.padEnd(14)} | quiet=${String(entry.quietIdle).padEnd(5)} saved=${String(entry.draftSaved).padEnd(5)} prompt=${String(entry.reloadPrompt).padEnd(5)} restored=${String(entry.restored).padEnd(5)} | ${entry.notes}`
    );
  };

  try {
    let [worker] = context.serviceWorkers();
    if (!worker) {
      worker = await context.waitForEvent('serviceworker', { timeout: 10000 });
    }
    const extensionId = new URL(worker.url()).host;

    const optPage = await context.newPage();
    await optPage.goto(`chrome-extension://${extensionId}/options.html`);
    await optPage.evaluate(async () => {
      const rt = globalThis.chrome.runtime;
      const items = [
        { fieldKey: 'fullName', category: 'identity', label: 'Full Name', value: 'Alex Rivera' },
        { fieldKey: 'email', category: 'contact', label: 'Email', value: 'alex.rivera@example.com' },
        { fieldKey: 'linkedin', category: 'links', label: 'LinkedIn', value: 'https://www.linkedin.com/in/alexrivera' },
        { fieldKey: 'github', category: 'links', label: 'GitHub', value: 'https://github.com/alexrivera' },
      ];
      for (const item of items) {
        await rt.sendMessage({
          type: 'SAVE_PROFILE_FIELD',
          fieldKey: item.fieldKey,
          category: item.category,
          isCustom: false,
          payload: {
            label: item.label,
            tokens: [item.fieldKey.toLowerCase()],
            values: [{ value: item.value, updatedAt: Date.now(), useCount: 1 }],
          },
        });
      }
    });

    const getStoredDraftCount = async (originHost) => {
      return await optPage.evaluate(async (host) => {
        const res = await globalThis.chrome.runtime.sendMessage({ type: 'LIST_SESSIONS' });
        if (!res?.ok || !Array.isArray(res.sessions)) return 0;
        return res.sessions
          .filter((s) => {
            try {
              const h = new URL(s.origin).hostname;
              return h === host || h.endsWith(`.${host}`) || host.endsWith(`.${h}`);
            } catch {
              return false;
            }
          })
          .reduce((acc, s) => acc + s.snapshotCount, 0);
      }, originHost);
    };

    for (const site of SITES) {
      const page = await context.newPage();
      const entry = {
        name: site.name,
        category: site.category,
        testedUrl: site.url,
        status: 'Fail',
        quietIdle: null,
        draftSaved: false,
        reloadPrompt: false,
        restored: false,
        inIframe: false,
        notes: '',
      };

      try {
        const resp = await page
          .goto(site.url, { waitUntil: 'domcontentloaded', timeout: 14000 })
          .catch(() => null);
        await page.waitForTimeout(2200);

        if (!resp) {
          entry.status = 'Unreachable';
          entry.notes = 'Navigation timed out or blocked';
          logEntry(entry);
          await page.close();
          continue;
        }

        if (resp.status() >= 400) {
          entry.status = resp.status() === 403 || resp.status() === 429 ? 'Auth/Bot-Gated' : 'Unreachable';
          entry.notes = `HTTP ${resp.status()}`;
          logEntry(entry);
          await page.close();
          continue;
        }

        const gate = await detectGateOrCaptcha(page);
        if (gate) {
          entry.status = 'Auth/Bot-Gated';
          entry.notes = gate;
          logEntry(entry);
          await page.close();
          continue;
        }

        if (site.followLinkPattern) {
          const hrefs = await page.evaluate(() =>
            Array.from(document.querySelectorAll('a[href]')).map((a) => a.href)
          );
          const match = hrefs.find((h) => site.followLinkPattern.test(h));
          if (match) {
            const jobUrl =
              site.appendPath && !match.endsWith(site.appendPath)
                ? `${match.replace(/\/$/, '')}${site.appendPath}`
                : match;
            entry.testedUrl = jobUrl;
            await page.goto(jobUrl, { waitUntil: 'domcontentloaded', timeout: 14000 }).catch(() => null);
            await page.waitForTimeout(2200);
            const postGate = await detectGateOrCaptcha(page);
            if (postGate) {
              entry.status = 'Auth/Bot-Gated';
              entry.notes = postGate;
              logEntry(entry);
              await page.close();
              continue;
            }
          }
        } else {
          entry.testedUrl = page.url();
        }

        const idlePrompt = await queryClosedOverlay(page, (n) => getAttr(n, 'data-testid') === 'dv-reload-prompt');
        const idleSave = await queryClosedOverlay(page, (n) => getAttr(n, 'data-testid') === 'dv-review-popup');
        entry.quietIdle = !idlePrompt && !idleSave;

        const found = await findVisibleTextField(page);
        if (!found) {
          entry.status = 'No Public Form';
          entry.notes = 'No public non-sensitive form field reachable without login/interaction';
          logEntry(entry);
          await page.close();
          continue;
        }

        entry.inIframe = found.isIframe;
        const testVal =
          found.meta.type === 'email' || /email/.test(found.meta.name)
            ? 'alex.compat@example.com'
            : found.meta.type === 'tel' || /phone/.test(found.meta.name)
              ? '5551234567'
              : 'Alex Rivera FormUndo Test';

        await found.locator.scrollIntoViewIfNeeded().catch(() => {});
        await page.waitForTimeout(250);
        await found.locator.click({ timeout: 4000 }).catch(() => {});
        await found.locator.fill(testVal, { timeout: 4000 });
        await page.waitForTimeout(1700);

        const fieldHost = new URL(found.frame.url()).hostname;
        const savedCount = await getStoredDraftCount(fieldHost);
        entry.draftSaved = savedCount > 0;

        if (!entry.draftSaved) {
          entry.status = 'Fail';
          entry.notes = `Typed into <${found.meta.tag} type=${found.meta.type} name=${found.meta.name || '(none)'}>${found.isIframe ? ' (iframe)' : ''} but 0 snapshots saved`;
          logEntry(entry);
          await page.close();
          continue;
        }

        await page.reload({ waitUntil: 'domcontentloaded', timeout: 14000 }).catch(() => null);
        await page.waitForTimeout(2400);

        // Scroll the target form field back into view (like a real user scrolling down to the form)
        const afterReloadField = await findVisibleTextField(page);
        if (afterReloadField) {
          await afterReloadField.locator.scrollIntoViewIfNeeded().catch(() => {});
          await page.waitForTimeout(450);
        }

        const reloadPromptBox = await queryClosedOverlay(
          page,
          (n) => getAttr(n, 'data-testid') === 'dv-reload-prompt'
        );
        entry.reloadPrompt = Boolean(reloadPromptBox);

        if (reloadPromptBox) {
          const restoreBtn = await queryClosedOverlay(page, (n) =>
            (getAttr(n, 'aria-label') || '').startsWith('Restore all')
          );
          if (restoreBtn) {
            await page.mouse.click(restoreBtn.x, restoreBtn.y);
            await page.waitForTimeout(700);
          }
          const restoredFound = await findVisibleTextField(page);
          if (restoredFound) {
            const valAfter = await restoredFound.locator.inputValue().catch(() => '');
            entry.restored = valAfter === testVal;
          }
        }

        if (entry.draftSaved && entry.reloadPrompt && entry.restored) {
          entry.status = 'Pass';
          entry.notes = `Captured & restored <${found.meta.tag} name=${found.meta.name || found.meta.type}>${found.isIframe ? ' inside iframe' : ''}`;
        } else if (entry.draftSaved && entry.reloadPrompt) {
          entry.status = 'Partial';
          entry.notes = 'Saved & prompted on reload, but restored value did not persist in re-rendered field';
        } else if (entry.draftSaved) {
          const prefilled = afterReloadField?.meta.initialVal ? ` (field pre-filled with "${afterReloadField.meta.initialVal.slice(0, 20)}")` : '';
          entry.status = 'Partial';
          entry.notes = `Draft saved in vault (${savedCount} snap), reload bar not shown${prefilled}`;
        }
      } catch (err) {
        entry.status = 'Error';
        entry.notes = err instanceof Error ? err.message.slice(0, 120) : String(err);
      }

      logEntry(entry);
      await page.close().catch(() => {});
    }

    await optPage.close();
  } finally {
    await context.close();
    fs.rmSync(userDataDir, { recursive: true, force: true });
  }

  fs.mkdirSync(path.dirname(OUT_JSON), { recursive: true });
  fs.writeFileSync(OUT_JSON, JSON.stringify({ testedAt: new Date().toISOString(), results }, null, 2));
  console.log(`\nWrote results to ${OUT_JSON}`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
