import { defineConfig } from 'wxt';

export default defineConfig({
  srcDir: 'src',
  modules: ['@wxt-dev/module-react'],
  manifest: ({ browser }) => ({
    name: 'FormUndo — Restore Lost Forms & Encrypted Drafts',
    short_name: 'FormUndo',
    description:
      'Back up web forms and rich-text drafts locally with AES-256-GCM encryption, accidental-wipe protection, and 1-click restore.',
    permissions: [
      'storage',
      'unlimitedStorage',
      'tabs',
      'contextMenus',
      'alarms',
    ],
    optional_permissions: ['identity'],
    optional_host_permissions: [
      'https://www.googleapis.com/*',
      'https://oauth2.googleapis.com/*',
      'https://api.dropboxapi.com/*',
      'https://content.dropboxapi.com/*',
      'https://*/*',
      'http://127.0.0.1/*',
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
      extension_pages: "script-src 'self'; object-src 'self'; connect-src 'self' https: http://127.0.0.1:*",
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
