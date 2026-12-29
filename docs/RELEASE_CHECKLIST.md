# FormUndo — Release, Beta & Weekly Monitoring Runbook (Phase H)

> **Important:** Do not submit publicly until the 2-week 10–20 person beta (`docs/BETA_PLAYBOOK_PHASE_H.md`) finishes with **zero open reports of any chat, search, code, or secret being saved**, owner approves `docs/PHASE_G_COMMERCIAL_AND_POLICY_PLAN.md`, and Google Cloud OAuth Client IDs (`docs/GOOGLE_OAUTH_SETUP.md`) are verified with a real Google account on Chrome, Edge, and Firefox.

---

## 1. Pre-Release Gate Checklist
- [ ] All owner-reported issues fixed and covered by regression tests
- [ ] Real Google Cloud OAuth Client IDs set in `.env.local` (`VITE_GOOGLE_CHROME_CLIENT_ID` & `VITE_GOOGLE_WEB_CLIENT_ID`)
- [ ] `npm run typecheck` passes (0 errors)
- [ ] `npm test` passes (100% unit tests + `< 2%` wrong on 100-field benchmark)
- [ ] `npm run test:e2e:core` passes (100%)
- [ ] `npm run test:e2e:audit` passes (100%, including `A8`)
- [ ] `in the separate private `formundo-website` repo: `npm run check && npm run build && npm run audit:seo`` passes and `https://formundo.xyz` is live (`/`, `/privacy`, `/permissions`, `/support`, `/download`)
- [ ] Google OAuth Branding Verification submitted (`docs/store/GOOGLE_OAUTH_BRANDING_CHECKLIST.md`)
- [ ] Real uninstall/reinstall Google Drive restore tested with a real Google account on Chrome, Edge, and Firefox
- [ ] 5 new users successfully save, restore, and fill without help

---

## 2. Build All Release Archives Locally

```bash
npm run release:pack
```

This creates verified store-ready archives in `release/v1.1.0/`:
1. `formundo-1.1.0-chrome.zip` — built with `STRIP_MANIFEST_KEY=1` (Chrome Web Store strips/rejects `"key"` in manifest)
2. `formundo-1.1.0-edge.zip` — Microsoft Edge Add-ons package (`STRIP_MANIFEST_KEY=1`)
3. `formundo-1.1.0-firefox.zip` — Firefox MV3 package (`formundo@hashirsajid58200p.github.io`, `data_collection_permissions: none`)
4. `formundo-1.1.0-firefox-source.zip` — clean reproducible source archive + `BUILD_FIREFOX_REVIEWER.md` for AMO reviewers
5. `SHA256SUMS.txt` — SHA-256 checksums for every archive

---

## 3. Small Beta First, Then Store Submission

### Step A: Small Beta (1–2 weeks)
- **Chrome Web Store:** Upload `formundo-1.0.0-chrome.zip` with visibility set to **Trusted Testers** (or Unlisted) first. Copy the CWS-assigned extension ID and public `key`, update your Chrome OAuth client's Application ID to match the CWS ID, and verify live Google sign-in + restore.
- **Firefox AMO:** Upload `formundo-1.0.0-firefox.zip` + `formundo-1.0.0-firefox-source.zip` (self-distributed/unlisted beta or listed).
- **Edge Add-ons:** Upload `formundo-1.0.0-edge.zip` and verify `launchWebAuthFlow` redirect URI matches your Edge Add-on ID.

### Step B: Public Submission
- Use exact title, summary, description, screenshots, and permission justifications from `docs/store/LISTING.md`.
- Publish Chrome Web Store, Microsoft Edge Add-ons, and Firefox AMO once beta feedback is clean.
- Note: Store review times are outside your control (typically 1–7 days).

---

## 4. Weekly Post-Launch Monitoring Routine
Every week after launch:
1. **Check store reviews** on Chrome Web Store, Edge Add-ons, and Firefox AMO; reply calmly to every bug report.
2. **Triage reported sites** in GitHub Issues (`https://github.com/hashirsajid58200p/formundo/issues`): reproduce each broken site with a Playwright test before fixing.
3. **Re-run compatibility check** (`node scripts/compatibility-check.mjs`) monthly or after major ATS/browser updates, and update `docs/COMPATIBILITY.md` honestly.
4. **Ship small patch releases** (`1.0.1`, `1.0.2`, …) with updated `CHANGELOG.md` and `npm run release:pack`.
