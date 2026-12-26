import fs from 'node:fs';
import path from 'node:path';
import { defineConfig } from 'wxt';

function readEnvLocalValue(key: string): string {
  const fromProc = process.env[key]?.trim();
  if (fromProc) return fromProc;
  for (const fname of ['.env.local', '.env']) {
    try {
      const fp = path.resolve(process.cwd(), fname);
      if (!fs.existsSync(fp)) continue;
      const lines = fs.readFileSync(fp, 'utf-8').split(/\r?\n/);
      for (const line of lines) {
        const trimmed = line.trim();
        if (!trimmed || trimmed.startsWith('#')) continue;
        const eq = trimmed.indexOf('=');
        if (eq <= 0) continue;
        if (trimmed.slice(0, eq).trim() === key) {
          return trimmed.slice(eq + 1).trim().replace(/^['"]|['"]$/g, '');
        }
      }
    } catch {
      // Ignore unreadable env file
    }
  }
  return '';
}

/**
 * Deterministic Chromium public key giving FormUndo a fixed Extension ID:
 *   ebnmlfhnibdcnghildoilmkaaaiaemca
 * Redirect URI:
 *   https://ebnmlfhnibdcnghildoilmkaaaiaemca.chromiumapp.org/oauth2
 *
 * For Chrome Web Store release uploads, set STRIP_MANIFEST_KEY=1 so CWS signs
 * with its store key (or set VITE_CHROME_MANIFEST_KEY to your CWS public key).
 */
const DEFAULT_CHROME_MANIFEST_KEY =
  'MIIBIjANBgkqhkiG9w0BAQEFAAOCAQ8AMIIBCgKCAQEAw9vH1MIWi1Ffjy3UKTs/FIxn6qUT7VGwmCnltRcDZjFuVDH43+840p+Pzu0cGjyAXx7LX4/OveGAojQioC+tStXO/53SXgHbaWf8agKp0hIgGHa1pnKTdW/0Qe51be9JjGfs/673WkHmq7uJ2uMSmhTJXCYjs6h+BWTL5X5/Lrg5tVDigeyHWmhLj0W+Ytb0VFOMzjKzDQ4QWMUXhKk2pqPlCerNJRttviD+eTpkQMx9rcMXoLDBZ+nCkBQND4msuO5r1MnWo1DtZfbDDRagkhcIt0u817vyh+7p1wIObEFPm0ASgRocZPQJCSC+OuYz7//ILx5PDLJd8h8UMsDAwQIDAQAB';

const CHROME_MANIFEST_KEY =
  process.env.STRIP_MANIFEST_KEY === '1'
    ? ''
    : (readEnvLocalValue('VITE_CHROME_MANIFEST_KEY') || DEFAULT_CHROME_MANIFEST_KEY);

const GOOGLE_CHROME_CLIENT_ID = (
  readEnvLocalValue('VITE_GOOGLE_CHROME_CLIENT_ID') ||
  readEnvLocalValue('VITE_GOOGLE_CLIENT_ID')
).trim();

export default defineConfig({
  srcDir: 'src',
  modules: ['@wxt-dev/module-react'],
  manifest: ({ browser }) => ({
    default_locale: 'en',
    name: 'FormUndo: Form Saver, Autofill & Form Recovery',
    short_name: 'FormUndo',
    description:
      'Never retype a form again. Recover lost answers and fill your saved links in one click. Stored in your own space.',
    ...(browser !== 'firefox' && CHROME_MANIFEST_KEY ? { key: CHROME_MANIFEST_KEY } : {}),
    ...(browser !== 'firefox' && GOOGLE_CHROME_CLIENT_ID
      ? {
          oauth2: {
            client_id: GOOGLE_CHROME_CLIENT_ID,
            scopes: ['https://www.googleapis.com/auth/drive.appdata'],
          },
        }
      : {}),
    permissions: [
      'storage',
      'unlimitedStorage',
      'activeTab',
      'contextMenus',
      'alarms',
    ],
    optional_permissions: ['identity'],
    optional_host_permissions: [
      'https://www.googleapis.com/*',
      'https://oauth2.googleapis.com/*',
      'https://api.dropboxapi.com/*',
      'https://content.dropboxapi.com/*',
    ],
    icons: {
      16: 'icons/icon-16.png',
      32: 'icons/icon-32.png',
      48: 'icons/icon-48.png',
      96: 'icons/icon-96.png',
      128: 'icons/icon-128.png',
    },
    action: {
      default_title: 'FormUndo',
      default_icon: {
        16: 'icons/icon-16.png',
        32: 'icons/icon-32.png',
        48: 'icons/icon-48.png',
        96: 'icons/icon-96.png',
        128: 'icons/icon-128.png',
      },
    },
    content_security_policy: {
      extension_pages:
        "script-src 'self'; object-src 'self'; connect-src 'self' https: http://127.0.0.1:*",
    },
    commands: {
      'open-time-machine': {
        suggested_key: {
          default: 'Alt+Shift+R',
        },
        description: 'Open FormUndo recovery drawer on the current page',
      },
    },
    ...(browser === 'firefox'
      ? {
          browser_specific_settings: {
            gecko: {
              id: 'formundo@hashirsajid58200p.github.io',
              strict_min_version: '121.0',
              data_collection_permissions: {
                required: ['none'],
              },
            },
          },
        }
      : {}),
  }),
});
