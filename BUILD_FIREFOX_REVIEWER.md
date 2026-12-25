# Building FormUndo for Firefox (AMO Reviewer Guide)

This source archive reproduces the exact `.output/firefox-mv3` extension bundle submitted to addons.mozilla.org.

## Environment
- **Node.js:** `>= 20.x` (tested on Node 20/22 LTS)
- **npm:** `>= 10.x`
- **OS:** Linux, macOS, or Windows

## Exact Build Commands

```bash
npm ci
npm run build:firefox
```

The built Firefox MV3 extension is written to:

```text
.output/firefox-mv3/
```

## Optional Build-Time Environment Variables (Google Drive OAuth)
If the submitted build includes Google Drive sync (`drive.appdata`), the only build-time environment variable injected is the public OAuth Web Client ID:

- `VITE_GOOGLE_WEB_CLIENT_ID` (public OAuth 2.0 client ID — no secret)

No remote code is fetched or executed at runtime (`script-src 'self'`). All TypeScript/React sources are bundled cleanly via Vite + WXT (`wxt build -b firefox --mv3`).

## Verification Commands (Optional)
```bash
npm run typecheck
npm test
```
