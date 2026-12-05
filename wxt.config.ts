import { defineConfig } from 'wxt';

export default defineConfig({
  srcDir: 'src',
  modules: ['@wxt-dev/module-react'],
  manifest: ({ browser }) => ({
    name: 'DraftVault — Zero-Loss Form & Draft Time-Machine',
    short_name: 'DraftVault',
    description:
      'Local AES-256-GCM encrypted backup for web forms and rich-text drafts with accidental-wipe protection and 1-click form restore.',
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
      128: 'icons/icon-128.png',
    },
    content_security_policy: {
      extension_pages: "script-src 'self'; object-src 'self'; connect-src 'none'",
    },
    commands: {
      'open-time-machine': {
        suggested_key: {
          default: 'Alt+Shift+R',
        },
        description: 'Open DraftVault Time-Machine overlay on the current page',
      },
    },
    ...(browser === 'firefox'
      ? {
          browser_specific_settings: {
            gecko: {
              id: 'draftvault@local.extension',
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
