# FormUndo Phase H — 2-Week Beta Playbook (10–20 Testers)

**Release Candidate:** `v1.1.0`  
**Target Cohort:** 10 to 20 real everyday users (mix of job seekers, students, and professionals using Chrome, Edge, and Firefox)  
**Duration:** 2 weeks (14 days)  
**Hard Exit Gate before public store submission:** **Zero open reports of a chat, search, one-time code (OTP), password, payment card, or national ID / CNIC being saved.**

---

## 1. Beta Distribution Channels

Build all verified release archives locally with:

```bash
npm run release:pack
```

Distribute from `release/v1.1.0/`:
- **Chrome (Primary — 8–12 testers):** Upload `formundo-1.1.0-chrome.zip` to Chrome Web Store with visibility set to **Trusted Testers** (or Unlisted). Record the CWS-assigned ID and update your Chrome OAuth Client ID before testing Google Drive sync.
- **Microsoft Edge (3–5 testers):** Upload `formundo-1.1.0-edge.zip` as a private/unlisted Edge Add-ons beta (or load unpacked `.output/chrome-mv3`).
- **Firefox (3–5 testers):** Upload `formundo-1.1.0-firefox.zip` + `formundo-1.1.0-firefox-source.zip` to Firefox AMO (unlisted/self-distributed beta) — this also closes the live Firefox testing gap noted in Phase F.

---

## 2. What Beta Testers Test (5-Minute Daily Routine)

Ask every tester to use FormUndo naturally for two weeks and specifically verify:

1. **First-run agreement:** Confirm FormUndo saves **nothing** before clicking **"I agree — enable FormUndo"**, and activates smoothly right after.
2. **Zero-write safety check (most critical):**
   - Use **5+ AI chats** (ChatGPT, Claude, Gemini, Perplexity, Poe) — confirm **0** drafts saved and **0** popups/icons shown.
   - Use **search boxes** (Google, DuckDuckGo, Bing, YouTube, Amazon, Wikipedia) — confirm **0** drafts saved.
   - Complete **5+ real login / OTP / 2FA flows** — confirm **0** codes, passwords, or email traps saved. *(Never share real codes in bug reports!)*
   - Fill a **Pakistan or international government/university form** with `Father Name`, `Mother's Name`, `CNIC`, and `DD/MM/YYYY` — confirm CNIC is never saved, Father/Mother names stay separate from your own name, and ambiguous dates are never guessed.
3. **Core promise check:**
   - Fill a real job application (Greenhouse, Lever, Workday, Google Forms, Typeform) with a long answer (`>= 30` chars), reload the tab, and restore in 1 click.
   - Submit a form with LinkedIn/GitHub/email, tick only what you want to keep, and fill a single LinkedIn field on another site in 1 click.
   - Open **Options → Drafts / Profile** and verify **"Why was this saved?"** makes sense and **"Wrong field"** deletes & blocks any misclassified field immediately.
4. **Optional Google Drive Sync check (once OAuth Client IDs are set):**
   - Connect Google Drive (`drive.appdata`), save a profile item + draft, wait 1 minute, uninstall FormUndo, reinstall, sign in + enter Sync Passphrase (or Recovery Key), and confirm everything returns cleanly.

---

## 3. Wrong-Save Triage Protocol (Fix Every Report!)

Every beta tester report uses `.github/ISSUE_TEMPLATE/wrong-save-report.yml` (never containing real secrets).

When a report arrives:
1. **Classify severity immediately:**
   - **P0 (Release Blocker):** Any AI chat, search query, OTP/verification code, password, payment card, or CNIC/national ID was saved as a draft OR queued for Profile.
   - **P1 (High):** Wrong person mapped (e.g., father/mother/recruiter/company saved as user), wrong link domain saved, or visible UI appeared on a non-form surface.
   - **P2 (Normal):** Legitimate form missed (false negative) or cosmetic overlap.
2. **Failing test first:** Add the exact sanitized HTML pattern to `tests/corpus/devPagesExtra.ts` (never touch the frozen holdout!) or `tests/e2e/smart-capture-gates.spec.ts` and confirm it fails before patching.
3. **Fix & ship patch beta:** Increment patch version (`1.1.1`, `1.1.2`, …), re-run full test suite (`npm test && npm run test:corpus && npm run test:corpus:holdout && npm run test:e2e`), and push updated beta zip to testers.

---

## 4. Final Go / No-Go Exit Gate (Before Public Store Submission)

Submit publicly to Chrome Web Store, Microsoft Edge Add-ons, and Firefox AMO **only** when every box below is checked:
- [ ] At least **10 testers** completed the **2-week** beta across Chrome, Edge, and Firefox
- [ ] **0 open P0 reports** of any chat, search, OTP/code, password, card, or CNIC/secret being saved
- [ ] Every P1 wrong-field report fixed with a regression test
- [ ] Real-account Google Drive `drive.appdata` uninstall/reinstall restore passed on **Chrome, Edge, and Firefox**
- [ ] Owner approved **Pricing, License, and Privacy / Limited Use text** (`docs/PHASE_G_COMMERCIAL_AND_POLICY_PLAN.md`)
- [ ] `npm run typecheck && npm test && npm run test:corpus && npm run test:corpus:holdout && npm run release:pack` all exit `0`
