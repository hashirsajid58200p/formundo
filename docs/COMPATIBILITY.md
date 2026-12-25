# FormUndo — Public Site Compatibility Table (30 Real Websites)

**Tested:** 2026-12-25  
**Build:** `phase-7-better-than-rest` (`.output/chrome-mv3`, Chromium headless via Playwright)  
**Reproducible script:** [`scripts/compatibility-check.mjs`](../scripts/compatibility-check.mjs)

> **Testing policy:** FormUndo never submits live website forms during automated testing and never bypasses login walls, CAPTCHAs, or anti-bot checks. Sites behind auth/bot gates are recorded honestly below so users know exactly what was verified and what was not.

---

## Summary (30 Real Sites)

| Status | Count | Meaning |
|---|---:|---|
| **Pass** | **14** | Draft saved to encrypted vault, 1-line reload recovery bar appeared, trusted click restored exact text |
| **Partial** | **4** | Draft saved to encrypted vault (recoverable via toolbar popup / `Alt+Shift+R`), but inline reload restore had a caveat |
| **Fail** | **1** | Visible field was typed into, but `0` snapshots were captured |
| **No Public Form** | **5** | Page loaded cleanly with quiet UI, but no public non-sensitive form input was reachable without sign-in or multi-step UI navigation |
| **Auth/Bot-Gated** | **4** | Blocked by HTTP 403/429 anti-bot rate limit or account login wall (not bypassed) |
| **Unreachable** | **2** | URL returned HTTP 404 or timed out during automated run |

---

## Full 30-Site Results (Failures Included)

| # | Site | Category | URL Tested | Status | Draft Saved | Reload Prompt | Restored | Observed Notes |
|---:|---|---|---|---|---|---|---|---|
| 1 | **Greenhouse** (Discord) | ATS / Job Board | `job-boards.greenhouse.io/discord/jobs/8942144002` | **Pass** | Yes | Yes | Yes | Captured & restored `<input name="first_name">` |
| 2 | **Greenhouse** (Figma) | ATS / Job Board | `boards.greenhouse.io/figma/jobs/6118332004` | **Pass** | Yes | Yes | Yes | Captured & restored `<input name="first_name">` |
| 3 | **Lever** (Palantir) | ATS / Job Board | `jobs.lever.co/palantir/.../apply` | **Pass** | Yes | Yes | Yes | Captured & restored `<input name="name">` after scrolling form into view |
| 4 | **Workday** (NVIDIA) | ATS / Job Board | `nvidia.wd5.myworkdayjobs.com/NVIDIAExternalCareerSite` | **Auth/Bot-Gated** | No | No | No | Returned HTTP `429` rate-limit to automated browser |
| 5 | **LinkedIn** | Job Board / Social | `www.linkedin.com/jobs` | **Pass*** | Yes | Yes | Yes | Captured & restored public page `<input name="session_key">`; logged-in Easy Apply modal requires an authenticated account |
| 6 | **Indeed** | Job Board | `www.indeed.com/` | **Auth/Bot-Gated** | No | No | No | Returned HTTP `403` anti-bot block (not bypassed) |
| 7 | **Google Forms** | Form Builder | `docs.google.com/forms/u/0/` | **Auth/Bot-Gated** | No | No | No | Redirected to Google sign-in wall; public responder form URL needs a live user-owned form |
| 8 | **Typeform** | Form Builder | `www.typeform.com/contact/` | **Unreachable** | No | No | No | Returned HTTP `404` on `/contact/`; live `form.typeform.com/to/...` forms require an active user form link |
| 9 | **Lever** (Spotify) | ATS / Job Board | `jobs.lever.co/spotify` | **No Public Form** | No | No | No | Listing page had no matching public `/apply` posting link |
| 10 | **Ashby** (Linear) | ATS / Job Board | `jobs.ashbyhq.com/linear` | **No Public Form** | No | No | No | Client-rendered job links did not expose a direct form on initial load |
| 11 | **Jotform** | Form Builder | `www.jotform.com/contact/` | **No Public Form** | No | No | No | Support hub requires picking a topic before revealing the form |
| 12 | **Supabase** | Dev / SaaS Form | `supabase.com/contact/sales` | **Pass** | Yes | Yes | Yes | Captured & restored `<input name="firstname">` |
| 13 | **PostHog** | Dev / SaaS Form | `posthog.com/talk-to-a-human` | **Pass** | Yes | Yes | Yes | Captured & restored `<input name="email">` |
| 14 | **Resend** | Dev / SaaS Form | `resend.com/support#contact` | **No Public Form** | No | No | No | Redirected to `/support#contact` where form requires tab/topic click (captured cleanly on earlier `/contact` form) |
| 15 | **Vercel** | Dev / SaaS Form | `vercel.com/contact/sales` | **Pass** | Yes | Yes | Yes | Captured & restored `<input name="name">` |
| 16 | **Stripe** | Payments / SaaS Form | `stripe.com/contact/sales` | **Pass** | Yes | Yes | Yes | Captured & restored `<input name="email">` |
| 17 | **Figma** | Design / SaaS Form | `www.figma.com/contact/` | **Partial** | Yes | Yes | **No** | **Failure note:** Saved & showed reload prompt, but page script re-rendered and cleared the restored field value immediately after click |
| 18 | **Notion** | Productivity / SaaS Form | `www.notion.com/contact-sales` | **Pass** | Yes | Yes | Yes | Captured & restored `<input name="email">` |
| 19 | **Slack** | Collaboration / SaaS Form | `slack.com/contact-sales` | **Pass** | Yes | Yes | Yes | Captured & restored `<input name="first_name">` |
| 20 | **Zendesk** | Support / SaaS Form | `www.zendesk.com/contact/` | **Partial** | Yes | No | No | Draft saved in vault (`1` snapshot); site's own persistence pre-filled the input on reload, so FormUndo stayed quiet |
| 21 | **Intercom** | Support / SaaS Form | `www.intercom.com/contact-sales` | **Fail** | **No** | **No** | **No** | **Failure note:** Typed into Base UI `<input type="email" name="email">`, `0` snapshots saved |
| 22 | **Cloudflare** | Infra / SaaS Form | `www.cloudflare.com/plans/enterprise/contact/` | **Auth/Bot-Gated** | No | No | No | Returned HTTP `403` anti-bot challenge (not bypassed) |
| 23 | **PlanetScale** | Dev / SaaS Form | `planetscale.com/contact` | **Pass** | Yes | Yes | Yes | Captured & restored `<input name="contact[firstname]">` |
| 24 | **Sentry** | Observability / SaaS Form | `sentry.io/contact/` | **Unreachable** | No | No | No | Navigation timed out (`>14s`) |
| 25 | **Clerk** | Dev / SaaS Form | `clerk.com/contact/sales` | **Pass** | Yes | Yes | Yes | Captured & restored `<input name="email">` |
| 26 | **Retool** | Dev / SaaS Form | `retool.com/demo` | **Pass** | Yes | Yes | Yes | Captured & restored `<input name="email">` |
| 27 | **Twilio** | API / SaaS Form | `www.twilio.com/en-us/help/sales` | **No Public Form** | No | No | No | Dynamic form widget did not mount within initial 2.2s window |
| 28 | **MongoDB** | Database / SaaS Form | `www.mongodb.com/company/contact` | **Partial** | Yes | No | No | Draft saved in vault (`1` snapshot), reload recovery bar did not appear automatically (manual copy/restore via popup still works) |
| 29 | **HTTPBin Forms** | Baseline HTML | `httpbin.org/forms/post` | **Pass** | Yes | Yes | Yes | Captured & restored `<input name="custname">` |
| 30 | **W3Schools HTML Forms** | Baseline HTML | `www.w3schools.com/html/html_forms.asp` | **Partial** | Yes | No | No | Draft saved in vault (`1` snapshot); HTML `<input value="John">` ships pre-filled on reload so FormUndo avoided overwriting non-empty text |

---

## Known Limitations & Follow-Ups Identified by This Test
1. **Intercom (`Fail`):** Base UI / controlled email input on `intercom.com/contact-sales` did not produce a snapshot during automated `fill()`. Needs deeper event/hydration investigation in a future patch.
2. **Figma (`Partial`):** FormUndo restored the field on click, then Figma's form framework re-rendered and cleared the controlled input state.
3. **Authenticated / Bot-Gated ATS & Builders:** Workday, Indeed, logged-in LinkedIn Easy Apply, Google Forms responder links, and Typeform `form.typeform.com/to/...` forms require manual human browser sessions (no automated bypass).
4. **Browser coverage:** This matrix was verified in Chromium only; Edge and Firefox live runs remain to be recorded.
