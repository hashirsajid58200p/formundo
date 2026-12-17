import { defineConfig } from 'wxt';

export default defineConfig({
  srcDir: 'src',
  modules: ['@wxt-dev/module-react'],
  manifest: ({ browser }) => ({
    name: 'FormUndo — Restore Lost Forms & Encrypted Drafts',
    short_name: 'FormUndo',
    description:
      'Automatically back up web forms and rich-text drafts locally with AES-256-GCM encryption, accidental-wipe shield, and 1-click form restore.',
    permissions: [
      'storage',
      'unlimitedStorage',
      'activeTab',
      'tabs',
      'contextMenus',
      'alarms',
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
      extension_pages: "script-src 'self'; object-src 'self'; connect-src 'none'",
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
              id: 'formundo@local.extension',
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
