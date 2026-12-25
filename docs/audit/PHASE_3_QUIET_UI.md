# FormUndo — Phase 3: Quiet Interface

- **Date:** 25 December 2026
- **Branch:** `phase-3-quiet-ui` (branched from `phase-2-capture`)
- **Exit Criteria:** On pages with nothing to offer, nothing is visible. Owner approves screenshots.

---

## Changes

1. **Removed Bottom-Right Cards (`A7`)**
   - `src/ui/TimeMachineOverlay.tsx`: Replaced fixed bottom-right `.dv-reload-prompt` / `.dv-autofill-prompt` cards with a single compact horizontal `.dv-inline-bar` anchored directly beside the first recoverable / matched field (with label-aware positioning so neither field labels nor page headings are obscured). Moved transient action toasts to compact top-center pills so zero elements ever sit fixed bottom-right.

2. **Focused-Field Icon On by Default, Leaves on Blur or Typing (`A6`, `A15`)**
   - `src/core/storage.ts`: Bumped `UI_DEFAULTS_VERSION = 3` (`showIndicator: false`, `showInlineTrigger: true`).
   - `src/entrypoints/capture.content.ts` & `src/ui/InlineFieldPopover.tsx`: Added `focusout` listener to hide the icon immediately on `Tab` or click blur, kept immediate hide on typing, set `tabIndex={-1}` on the icon so `Tab` order stays native, and added `Alt+ArrowDown` + `ArrowDown`/`ArrowUp`/`Escape` keyboard navigation inside the popover.

3. **Compact Post-Submit Save Sheet with 12-Second Auto-Close (`A15`)**
   - `src/ui/TimeMachineOverlay.tsx`: Moved the post-submit save sheet (`.dv-save-sheet`) to top-right (`top: 14px; right: 14px`) with a 12-second Coral countdown bar that pauses on hover or keyboard focus-within and auto-closes without discarding — keeping all pending items waiting in the toolbar badge and popup.

4. **"Never on this site" + Keyboard & Screen Reader Support (`A15`)**
   - Wired `onNeverOnThisSite` (`ADD_BLOCKED_DOMAIN`) into the inline recovery bar, inline autofill bar, inline field popover, post-submit save sheet, and toolbar popup (`PopupApp.tsx`).
   - Added a visually-hidden `aria-live="polite" aria-atomic="true"` live region inside the closed Shadow DOM and `Escape` dismissal for both the inline bar and save sheet.

---

## Verified Evidence (Real Chromium MV3)

- `npm run typecheck`: **PASS** (0 errors)
- `npm test`: **PASS** (12 files · **70/70** unit tests)
- `npm run build` & `npm run build:firefox`: **PASS**
- `npm run test:e2e:core`: **PASS** (**16/16** Chromium MV3 regression tests)
- `npm run test:e2e:audit`: **14 passed / 2 failed**
  - **Passed (Phases 1 + 2 + 3 + A6):** `A1`, `A1b`, `A2`, `A3`, `A4`, `A5`, `A6` (single LinkedIn field), `A7` (no bottom-right card), `A10`, `A11`, `A12`, `A13`, `A14`, `A15` (idle invisible, blur/typing dismiss, 12s auto-close -> popup persistence, Never on this site)
  - **Remaining (Phases 5 & 6 only):** `A9` (Phase 5 — draft retention presets & default 3 days), `A8` (Phase 6 — built-in Google OAuth Client ID + token renewal)

---

## What Was Not Tested

- **Edge and Firefox live browser runs** (both MV3 bundles compiled cleanly; Playwright E2E and screenshot capture ran on Chromium).
- **Real assistive technology software (NVDA / VoiceOver / Orca):** Verified ARIA roles, `aria-live="polite"` region, `Alt+Down` / `ArrowDown` / `ArrowUp` / `Escape` keyboard support, and `:focus-visible` outlines in Chromium DOM; manual screen-reader pass is planned in Phase 8.
