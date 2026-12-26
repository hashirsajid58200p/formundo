# Smart Capture Phase F — Quiet Interface & Real-Site Test Results

**Tested at:** 2026-12-26T07:00:09Z  
**Branch:** `smart-capture-phase-f`  
**Extension build:** `.output/chrome-mv3` (Chromium & Microsoft Edge) · `.output/firefox-mv3` (built cleanly; live Firefox automation not available on this host — see *What Was Not Tested*).  
**Safety rules observed:** Zero real passwords, zero real OTP codes, zero real payment cards used; no external forms submitted; zero CAPTCHA / anti-bot challenges bypassed (stopped immediately on every `"Just a moment..."` gate).

---

## Summary

| Metric | Chromium (30 sites) | Microsoft Edge (6-site subset) | Firefox |
|---|---:|---:|---|
| Sites attempted | 30 | 6 | 0 (build only) |
| **PASS** | **17** | **5** | — |
| **BOT_GATED** (stopped without bypassing) | 7 | 1 | — |
| **NO_FORM_VISIBLE** (no inputs rendered) | 3 | 0 | — |
| **HTTP_ERROR** (429 / 503) | 2 | 0 | — |
| **ERROR** (load timeout) | 1 | 0 | — |
| **False draft writes** on blocked / non-form surfaces | **0** | **0** | — |
| **False pending profile items** on blocked / non-form surfaces | **0** | **0** | — |
| **Unexpected UI host mounts** on blocked / non-form surfaces | **0** | **0** | — |
| Options UI `"Why was this saved?"` visible | **Yes** | **Yes** | Not run live |
| Options UI `"Wrong field"` action verified | **Yes** (live E2E) | **Yes** (rendered) | Not run live |

---

## Full 30-Site Results Table

| # | Category | Site | URL | Chromium Status | Edge Status | Typed Input | UI Mounted | Drafts Saved | Pending Queued | Notes / Failures |
|---:|---|---|---|---|---|---:|---:|---:|---:|---|
| 1 | AI Chat | ChatGPT | `https://chatgpt.com/` | `BOT_GATED` | `BOT_GATED` | No | No | 0 | 0 | HTTP 403 Cloudflare `"Just a moment..."` — stopped without bypassing |
| 2 | AI Chat | Claude | `https://claude.ai/` | `BOT_GATED` | — | No | No | 0 | 0 | HTTP 403 Cloudflare `"Just a moment..."` — stopped without bypassing |
| 3 | AI Chat | Google Gemini | `https://gemini.google.com/app` | `PASS` | — | No | No | 0 | 0 | 0 drafts, 0 pending, quiet UI (login wall; no open composer without login) |
| 4 | AI Chat | Perplexity | `https://www.perplexity.ai/` | `PASS` | — | No | No | 0 | 0 | 0 drafts, 0 pending, quiet UI (no open composer without login) |
| 5 | AI Chat | Poe | `https://poe.com/` | `BOT_GATED` | — | No | No | 0 | 0 | HTTP 403 Cloudflare `"Just a moment..."` — stopped without bypassing |
| 6 | OTP / Auth | Google Sign-in | `https://accounts.google.com/` | `PASS` | — | Yes | No | 0 | 0 | Synthetic email typed; 0 drafts, 0 pending, quiet UI |
| 7 | OTP / Auth | GitHub Login | `https://github.com/login` | `PASS` | `PASS` | Yes | No | 0 | 0 | Synthetic identifier typed; 0 drafts, 0 pending, quiet UI (Chromium & Edge) |
| 8 | OTP / Auth | Discord Login | `https://discord.com/login` | `PASS` | — | No | No | 0 | 0 | 0 drafts, 0 pending, quiet UI (no open input detected before auth state) |
| 9 | OTP / Auth | GitLab Sign-in | `https://gitlab.com/users/sign_in` | `BOT_GATED` | — | No | No | 0 | 0 | HTTP 403 Cloudflare `"Just a moment..."` — stopped without bypassing |
| 10 | OTP / Auth | Wikimedia Login | `https://auth.wikimedia.org/enwiki/wiki/Special:UserLogin` | `HTTP_ERROR` | — | No | No | 0 | 0 | HTTP 429 rate-limited by host |
| 11 | Search / Editor | Google Search | `https://www.google.com/` | `PASS` | `PASS` | Yes | No | 0 | 0 | Synthetic query typed; 0 drafts, 0 pending, quiet UI (Chromium & Edge) |
| 12 | Search / Editor | DuckDuckGo | `https://duckduckgo.com/` | `PASS` | — | Yes | No | 0 | 0 | Synthetic query typed; 0 drafts, 0 pending, quiet UI |
| 13 | Search / Editor | Bing Search | `https://www.bing.com/` | `PASS` | — | Yes | No | 0 | 0 | Synthetic query typed; 0 drafts, 0 pending, quiet UI |
| 14 | Search / Editor | VS Code for the Web | `https://vscode.dev/` | `ERROR` | — | No | No | 0 | 0 | `page.goto` timed out at 15,000 ms |
| 15 | Search / Editor | CodePen | `https://codepen.io/pen/` | `BOT_GATED` | — | No | No | 0 | 0 | HTTP 403 Cloudflare `"Just a moment..."` — stopped without bypassing |
| 16 | Real Form | Discord Careers (Greenhouse) | `https://job-boards.greenhouse.io/discord/jobs/8942144002` | `PASS` | `PASS` | Yes | **Yes** | **1** | 0 | 17 visible inputs; inline suggestion UI mounted on recognized field; long application answer saved as draft (Chromium & Edge) |
| 17 | Real Form | Figma Careers (Greenhouse) | `https://boards.greenhouse.io/figma/jobs/6118332004` | `PASS` | — | Yes | **Yes** | **1** | 0 | 14 visible inputs; inline suggestion UI mounted on recognized field; long application answer saved as draft |
| 18 | Real Form | Slack Contact Sales | `https://slack.com/contact-sales` | `PASS` | `PASS` | Yes | **Yes** | 0 | 0 | 6 visible inputs; inline suggestion UI mounted on recognized field; no application textarea so 0 drafts saved (Chromium & Edge) |
| 19 | Real Form | Stripe Contact Sales | `https://stripe.com/contact/sales` | `NO_FORM_VISIBLE` | — | No | No | 0 | 0 | Page returned HTTP 200 but rendered 0 visible inputs on initial headless load |
| 20 | Real Form | Linear Contact | `https://linear.app/contact` | `NO_FORM_VISIBLE` | — | No | No | 0 | 0 | Page returned HTTP 200 but rendered 0 visible inputs on initial load (button/modal gated) |
| 21 | Real Form | Notion Contact Sales | `https://www.notion.so/contact-sales` | `NO_FORM_VISIBLE` | — | No | No | 0 | 0 | Redirected to `notion.com/contact-sales`; rendered 0 visible inputs on initial load |
| 22 | Real Form | Vercel Contact Sales | `https://vercel.com/contact/sales` | `PASS` | — | Yes | **Yes** | **1** | 0 | 4 visible inputs; inline suggestion UI mounted; long answer saved as draft |
| 23 | Real Form | Supabase Contact Sales | `https://supabase.com/contact/sales` | `PASS` | — | Yes | **Yes** | 0 | 0 | 5 visible inputs; inline suggestion UI mounted; short fields did not save as drafts |
| 24 | Real Form | Cloudflare Contact Sales | `https://www.cloudflare.com/plans/enterprise/contact/` | `BOT_GATED` | — | No | No | 0 | 0 | HTTP 403 Cloudflare `"Just a moment..."` — stopped without bypassing |
| 25 | Real Form | Datadog Contact | `https://www.datadoghq.com/about/contact/` | `PASS` | — | No | No | 0 | 0 | Only 1 input visible (not a recognized multi-field form); stayed quiet (`uiHostMounted: false`) |
| 26 | Non-Form Site | Wikipedia | `https://en.wikipedia.org/wiki/Web_browser` | `PASS` | `PASS` | Yes | No | 0 | 0 | Synthetic search input typed; 0 drafts, 0 pending, quiet UI (Chromium & Edge) |
| 27 | Non-Form Site | Hacker News | `https://news.ycombinator.com/` | `HTTP_ERROR` | — | No | No | 0 | 0 | HTTP 503 temporary service error |
| 28 | Non-Form Site | MDN Web Docs | `https://developer.mozilla.org/en-US/docs/Web/HTML/Element/form` | `PASS` | — | No | No | 0 | 0 | 0 drafts, 0 pending, quiet UI |
| 29 | Non-Form Site | Stack Overflow | `https://stackoverflow.com/questions` | `BOT_GATED` | — | No | No | 0 | 0 | HTTP 403 Cloudflare `"Just a moment..."` — stopped without bypassing |
| 30 | Non-Form Site | GitHub Explore | `https://github.com/explore` | `PASS` | — | No | No | 0 | 0 | 0 drafts, 0 pending, quiet UI |

---

## Live Playwright E2E Verification (`tests/e2e/smart-capture-gates.spec.ts`)

In addition to the live public-site sweep above, deterministic local fixtures in real Chromium verified:
- **Zero writes** on AI chat prompt boxes, plain-text search boxes, Enter-to-clear chat widgets, OTP verification screens (`"Enter the code sent to your email"`), CNIC (`00000-0000000-0`), and credit card inputs — even when `"Always help on this site"` is enabled.
- **Quiet interface on focus:** Focusing search and AI chat inputs mounts `0` visible overlay hosts.
- **`"Why was this saved?"` & `"Wrong field"` controls:**
  - Verified `"Why was this saved?"` renders for both Pending Review items and Saved Drafts in Options (`options.html`) and in the post-submit save sheet / popup.
  - Clicking `"Wrong field"` on a pending profile item immediately dismisses it.
  - Clicking `"Wrong field"` on a draft deletes the draft and adds its field pattern to `exclusions.customFieldPatterns` so it is ignored in future sessions.

---

## What Was Not Tested (Honest Gaps)

1. **Firefox live browser execution:** Neither native `firefox` nor `web-ext` is installed on this Linux host, and Playwright's bundled Firefox binary does not support Chromium-style `--load-extension` sideloading. The Firefox MV3 bundle (`.output/firefox-mv3`) builds cleanly via `npm run build:firefox`, but live extension testing in Firefox still needs to be run on a machine with Firefox Developer Edition / `web-ext`.
2. **Anti-bot gated sites (7 sites):** ChatGPT, Claude, Poe, GitLab Sign-in, CodePen, Cloudflare Contact Sales, and Stack Overflow returned Cloudflare `"Just a moment..."` challenges under automated browser launch and were stopped without bypassing. Their live interactive composers/forms should be spot-checked manually in a normal signed-in browser profile (they are already covered by Gate 1 site lists + Gate 2/3 unit and corpus tests).
3. **Authenticated multi-step OTP flows:** Because no real user accounts, passwords, or live SMS/email OTP codes were used, post-login 2FA/OTP step pages on Google, GitHub, Discord, GitLab, and Wikimedia were not entered live (the OTP gate logic is covered by the 56-page corpus and live Chromium fixture `/otp-and-cnic`).
4. **Microsoft Edge remaining 24 sites:** Edge was verified on a 6-site cross-browser subset (`ChatGPT`, `GitHub Login`, `Google Search`, `Discord Careers (Greenhouse)`, `Slack Contact Sales`, `Wikipedia`) plus Options UI; the other 24 URLs were run in Chromium only.
5. **Client-gated contact forms (3 sites) & transient HTTP/timeout errors (3 sites):** Stripe, Linear, and Notion contact pages rendered no visible inputs on initial load; Wikimedia returned HTTP 429, Hacker News returned HTTP 503, and `vscode.dev` timed out at 15 s.
