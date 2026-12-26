import React, { useEffect, useMemo, useRef, useState } from 'react';
import { computeWordDiff, formatRelativeTime } from '@/core/diff';
import type { ProfileSuggestion } from '@/core/semanticClassifier';
import type { FieldSnapshot, FormSnapshot, PendingReviewEntry } from '@/core/types';
import { describeWhyProfileSaved } from '@/core/whySaved';
import {
  CloseIcon,
  CopyIcon,
  LockIcon,
  RestoreIcon,
  ShieldIcon,
  UserIcon,
  VaultLogoIcon,
} from './Icons';
import {
  INLINE_POPOVER_STYLES,
  InlineFieldPopover,
  type InlineFieldTarget,
} from './InlineFieldPopover';

function isTrustedClick(e: React.SyntheticEvent | Event): boolean {
  const native = 'nativeEvent' in e && e.nativeEvent ? e.nativeEvent : e;
  return native.isTrusted === true;
}

export interface TimeMachineOverlayProps {
  open: boolean;
  locked: boolean;
  form: FormSnapshot | null;
  history: FieldSnapshot[];
  initialFieldKey?: string;
  onClose: () => void;
  onRestoreForm: (fields: FieldSnapshot[]) => Promise<string>;
  onRestoreField: (snapshot: FieldSnapshot) => Promise<string>;
  onUnlock: (passphrase: string) => Promise<boolean>;
  onRefresh: () => Promise<void>;
}

export const OVERLAY_STYLES = `
.dv-pill {
  position: fixed;
  right: 16px;
  bottom: 16px;
  z-index: 2147483640;
  display: inline-flex;
  align-items: center;
  gap: 8px;
  height: 36px;
  background: var(--dv-surface);
  color: var(--dv-text);
  border: 1px solid var(--dv-border-strong);
  border-radius: var(--dv-radius-md);
  padding: 0 12px 0 8px;
  font-family: var(--dv-font);
  font-size: 12.5px;
  font-weight: 500;
  font-variant-numeric: tabular-nums;
  box-shadow: var(--dv-shadow-md);
  cursor: pointer;
  transition: border-color 140ms ease, background-color 140ms ease;
}
.dv-pill:hover {
  border-color: var(--dv-brand);
  background: var(--dv-bg);
}
.dv-pill-dot {
  width: 6px;
  height: 6px;
  border-radius: 9999px;
  background: var(--dv-brand);
}
.dv-pill-dot.amber {
  background: var(--dv-warn);
}
.dv-toast {
  position: fixed;
  top: 14px;
  left: 50%;
  transform: translateX(-50%);
  z-index: 2147483645;
  display: inline-flex;
  align-items: center;
  gap: 8px;
  background: var(--dv-surface);
  color: var(--dv-text);
  border: 1px solid var(--dv-border-strong);
  border-radius: 999px;
  padding: 6px 12px;
  font-family: var(--dv-font);
  font-size: 12px;
  font-weight: 500;
  box-shadow: var(--dv-shadow-md);
  max-width: calc(100vw - 28px);
}
dialog.dv-dialog {
  padding: 0;
  margin: auto 16px auto auto;
  border: 1px solid var(--dv-border-strong);
  border-radius: var(--dv-radius-lg);
  background: var(--dv-bg);
  color: var(--dv-text);
  width: min(520px, calc(100vw - 32px));
  max-height: calc(100vh - 32px);
  overflow: hidden;
  box-shadow: var(--dv-shadow-lg);
  font-family: var(--dv-font);
}
dialog.dv-dialog[open] {
  display: flex;
  flex-direction: column;
}
dialog.dv-dialog:modal {
  overscroll-behavior: contain;
}
dialog.dv-dialog::backdrop {
  background: rgba(0, 0, 0, 0.36);
  overflow: hidden;
  overscroll-behavior: contain;
}
.dv-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 12px 16px;
  border-bottom: 1px solid var(--dv-border);
  background: var(--dv-surface);
}
.dv-head-title {
  display: flex;
  align-items: center;
  gap: 8px;
  margin: 0;
  font-size: 14px;
  font-weight: 600;
  color: var(--dv-text);
}
.dv-body {
  padding: 16px;
  overflow-y: auto;
  display: flex;
  flex-direction: column;
  gap: 12px;
}
.dv-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  flex-wrap: wrap;
}
.dv-field-pills {
  display: flex;
  gap: 6px;
  flex-wrap: wrap;
}
.dv-field-chip {
  height: 30px;
  padding: 0 10px;
  border-radius: var(--dv-radius-md);
  border: 1px solid var(--dv-border);
  background: var(--dv-surface);
  color: var(--dv-text-secondary);
  font-size: 12px;
  font-weight: 500;
  max-width: 220px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  transition: background-color 140ms ease, color 140ms ease, border-color 140ms ease;
}
.dv-field-chip:hover {
  border-color: var(--dv-border-strong);
  color: var(--dv-text);
}
.dv-field-chip.active {
  background: var(--dv-brand-soft);
  color: var(--dv-brand);
  border-color: var(--dv-brand-border);
}
.dv-meta {
  font-size: 12px;
  color: var(--dv-text-muted);
  font-variant-numeric: tabular-nums;
}
.dv-scrubber-panel {
  background: var(--dv-surface);
  border: 1px solid var(--dv-border);
  border-radius: var(--dv-radius-lg);
  padding: 16px;
  display: flex;
  flex-direction: column;
  gap: 12px;
}
.dv-check-inline {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  font-size: 12px;
  color: var(--dv-text-secondary);
  cursor: pointer;
}
.dv-sr-only {
  position: fixed;
  width: 1px;
  height: 1px;
  padding: 0;
  margin: -1px;
  overflow: hidden;
  clip: rect(0, 0, 0, 0);
  white-space: nowrap;
  border: 0;
}
.dv-inline-bar {
  position: fixed;
  z-index: 2147483644;
  display: inline-flex;
  align-items: center;
  gap: 6px;
  max-width: calc(100vw - 16px);
  min-height: 34px;
  padding: 3px 6px 3px 9px;
  background: var(--dv-surface);
  color: var(--dv-text);
  border: 1px solid var(--dv-border-strong);
  border-radius: 10px;
  box-shadow: var(--dv-shadow-md);
  font-family: var(--dv-font);
  font-size: 12px;
  white-space: nowrap;
}
.dv-inline-bar-label {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  font-weight: 600;
  color: var(--dv-text);
  margin-right: 2px;
}
.dv-inline-bar-meta {
  font-weight: 400;
  color: var(--dv-text-muted);
  font-variant-numeric: tabular-nums;
}
.dv-inline-bar .dv-btn-sm {
  height: 24px;
  padding: 0 8px;
  font-size: 11.5px;
  border-radius: 6px;
}
.dv-never-link {
  border: 0;
  background: transparent;
  padding: 2px 6px;
  height: 24px;
  border-radius: 6px;
  font-size: 11px;
  color: var(--dv-text-muted);
  cursor: pointer;
  white-space: nowrap;
}
.dv-never-link:hover {
  color: var(--dv-danger);
  background: var(--dv-danger-bg);
}
.dv-reload-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}
.dv-reload-title {
  display: inline-flex;
  align-items: center;
  gap: 7px;
  font-size: 13px;
  font-weight: 600;
  color: var(--dv-text);
}
.dv-reload-actions {
  display: flex;
  align-items: center;
  gap: 6px;
}
.dv-reload-actions .dv-btn-brand {
  flex: 1;
}
.dv-save-sheet {
  position: fixed;
  top: 14px;
  right: 14px;
  z-index: 2147483646;
  width: 316px;
  max-width: calc(100vw - 28px);
  max-height: min(360px, calc(100vh - 28px));
  background: var(--dv-surface);
  color: var(--dv-text);
  border: 1px solid var(--dv-border-strong);
  border-radius: var(--dv-radius-lg);
  padding: 12px 13px 11px;
  box-shadow: var(--dv-shadow-lg);
  font-family: var(--dv-font);
  display: flex;
  flex-direction: column;
  gap: 8px;
  overflow: hidden;
}
.dv-save-progress {
  position: absolute;
  top: 0;
  left: 0;
  right: 0;
  height: 2.5px;
  background: var(--dv-surface-2);
  overflow: hidden;
}
.dv-save-progress-bar {
  height: 100%;
  width: 100%;
  background: var(--dv-brand);
  transform-origin: left center;
  animation: dv-countdown 12s linear forwards;
}
.dv-save-sheet:hover .dv-save-progress-bar,
.dv-save-sheet:focus-within .dv-save-progress-bar {
  animation-play-state: paused;
}
@keyframes dv-countdown {
  from { transform: scaleX(1); }
  to { transform: scaleX(0); }
}
.dv-review-list {
  display: flex;
  flex-direction: column;
  gap: 6px;
  overflow: auto;
  padding-right: 2px;
}
.dv-review-row {
  display: flex;
  align-items: flex-start;
  gap: 8px;
  padding: 6px 9px;
  border: 1px solid var(--dv-border);
  border-radius: var(--dv-radius-md);
  background: var(--dv-bg);
  cursor: pointer;
}
.dv-review-row input[type='checkbox'] {
  margin-top: 3px;
  flex: 0 0 auto;
  width: 14px;
  height: 14px;
  accent-color: var(--dv-brand);
  cursor: pointer;
}
.dv-review-row-body {
  display: flex;
  flex-direction: column;
  gap: 1px;
  min-width: 0;
  flex: 1;
}
.dv-review-label {
  font-size: 10.5px;
  font-weight: 600;
  color: var(--dv-text-muted);
  text-transform: uppercase;
  letter-spacing: 0.02em;
}
.dv-review-value {
  font-size: 12.5px;
  color: var(--dv-text);
  word-break: break-word;
}
.dv-save-foot {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  padding-top: 2px;
}
${INLINE_POPOVER_STYLES}
`;

export function TimeMachineOverlay({
  open,
  locked,
  form,
  history,
  initialFieldKey,
  onClose,
  onRestoreForm,
  onRestoreField,
  onUnlock,
  onRefresh,
}: TimeMachineOverlayProps): React.ReactElement {
  const dialogRef = useRef<HTMLDialogElement | null>(null);
  const restoreAllBtnRef = useRef<HTMLButtonElement | null>(null);
  const [selectedFieldKey, setSelectedFieldKey] = useState<string>('');
  const [versionIndex, setVersionIndex] = useState<number>(0);
  const [showDiff, setShowDiff] = useState<boolean>(false);
  const [statusMsg, setStatusMsg] = useState<string>('');
  const [passphrase, setPassphrase] = useState<string>('');
  const [unlockError, setUnlockError] = useState<string>('');
  const [busy, setBusy] = useState<boolean>(false);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;

    if (open && !dialog.open) {
      dialog.showModal();
    } else if (!open && dialog.open) {
      dialog.close();
    }
  }, [open]);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;

    const handleClose = () => {
      dialog.returnValue = '';
      onClose();
    };
    dialog.addEventListener('close', handleClose);

    if ('closedBy' in HTMLDialogElement.prototype) {
      return () => dialog.removeEventListener('close', handleClose);
    }

    const outside = (e: PointerEvent): boolean => {
      const r = dialog.getBoundingClientRect();
      return e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom;
    };

    let pressedOutside = false;
    const onDown = (e: PointerEvent) => {
      pressedOutside = outside(e);
    };
    const onUp = (e: PointerEvent) => {
      if (pressedOutside && outside(e) && dialog.open) {
        dialog.close();
      }
    };

    dialog.addEventListener('pointerdown', onDown);
    dialog.addEventListener('pointerup', onUp);
    return () => {
      dialog.removeEventListener('close', handleClose);
      dialog.removeEventListener('pointerdown', onDown);
      dialog.removeEventListener('pointerup', onUp);
    };
  }, [onClose]);

  const fields = form?.fields ?? [];

  useEffect(() => {
    if (!open) {
      setStatusMsg('');
      setUnlockError('');
      return;
    }
    if (initialFieldKey && fields.some((f) => f.fieldKey === initialFieldKey)) {
      setSelectedFieldKey(initialFieldKey);
    } else if (fields.length > 0 && !fields.some((f) => f.fieldKey === selectedFieldKey)) {
      setSelectedFieldKey(fields[0]!.fieldKey);
    }
  }, [open, initialFieldKey, fields, selectedFieldKey]);

  useEffect(() => {
    if (open && !locked && fields.length > 0) {
      restoreAllBtnRef.current?.focus();
    }
  }, [open, locked, fields.length]);

  const fieldVersions = useMemo(() => {
    return history
      .filter((item) => item.fieldKey === selectedFieldKey)
      .sort((a, b) => a.createdAt - b.createdAt);
  }, [history, selectedFieldKey]);

  useEffect(() => {
    if (fieldVersions.length > 0) {
      setVersionIndex(fieldVersions.length - 1);
    } else {
      setVersionIndex(0);
    }
  }, [selectedFieldKey, fieldVersions.length]);

  const currentSnap = fieldVersions[versionIndex];
  const prevSnap = versionIndex > 0 ? fieldVersions[versionIndex - 1] : undefined;

  const diffSegments = useMemo(() => {
    if (!currentSnap) return [];
    if (!showDiff || !prevSnap) {
      return [{ type: 'equal' as const, text: currentSnap.payload.value }];
    }
    return computeWordDiff(prevSnap.payload.value, currentSnap.payload.value);
  }, [currentSnap, prevSnap, showDiff]);

  const handleRestoreEntireForm = async (e: React.MouseEvent) => {
    if (!isTrustedClick(e)) return;
    if (!fields.length || busy) return;
    setBusy(true);
    try {
      const msg = await onRestoreForm(fields);
      setStatusMsg(msg);
    } finally {
      setBusy(false);
    }
  };

  const handleRestoreSelected = async (e: React.MouseEvent) => {
    if (!isTrustedClick(e)) return;
    if (!currentSnap || busy) return;
    setBusy(true);
    try {
      const msg = await onRestoreField(currentSnap);
      setStatusMsg(msg);
    } finally {
      setBusy(false);
    }
  };

  const handleCopy = async (e: React.MouseEvent) => {
    if (!isTrustedClick(e)) return;
    if (!currentSnap) return;
    try {
      await navigator.clipboard.writeText(currentSnap.payload.value);
      setStatusMsg('Copied to clipboard');
    } catch {
      setStatusMsg('Clipboard blocked on this page');
    }
  };

  const handleUnlockSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!passphrase || busy) return;
    setBusy(true);
    setUnlockError('');
    try {
      const ok = await onUnlock(passphrase);
      if (ok) {
        setPassphrase('');
        await onRefresh();
      } else {
        setUnlockError('Incorrect passphrase');
      }
    } finally {
      setBusy(false);
    }
  };

  return (
    <dialog
      ref={dialogRef}
      className="dv-dialog"
      aria-labelledby="dv-overlay-title"
      {...({ closedby: 'any' } as Record<string, string>)}
    >
      <header className="dv-head">
        <h1 id="dv-overlay-title" className="dv-head-title">
          <VaultLogoIcon size={20} />
          <span>FormUndo</span>
          <kbd className="dv-kbd">Alt+Shift+R</kbd>
        </h1>
        <button
          type="button"
          className="dv-btn dv-btn-ghost dv-btn-sm dv-icon-btn"
          aria-label="Close FormUndo"
          onClick={() => dialogRef.current?.close()}
        >
          <CloseIcon size={15} />
        </button>
      </header>

      <div className="dv-body">
        {statusMsg ? <div className="dv-banner">{statusMsg}</div> : null}

        {locked ? (
          <form onSubmit={handleUnlockSubmit} className="dv-scrubber-panel">
            <div className="dv-row">
              <span
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: 6,
                  fontWeight: 500,
                }}
              >
                <LockIcon size={15} />
                <span>Vault locked</span>
              </span>
            </div>
            <p className="dv-meta">Enter your passphrase to view drafts on this page.</p>
            <input
              type="password"
              className="dv-input"
              placeholder="Vault passphrase"
              value={passphrase}
              onChange={(e) => setPassphrase(e.target.value)}
              autoFocus
            />
            {unlockError ? <div className="dv-banner dv-banner-error">{unlockError}</div> : null}
            <button type="submit" className="dv-btn dv-btn-primary" disabled={busy || !passphrase}>
              {busy ? 'Unlocking…' : 'Unlock Vault'}
            </button>
          </form>
        ) : fields.length === 0 ? (
          <div className="dv-scrubber-panel">
            <span style={{ fontWeight: 500 }}>No drafts on this page</span>
            <p className="dv-meta">Drafts save automatically while you type.</p>
          </div>
        ) : (
          <>
            <div className="dv-row">
              <div>
                <div style={{ fontWeight: 500, fontSize: 13 }} className="dv-num">
                  {fields.length} {fields.length === 1 ? 'field' : 'fields'}
                </div>
                <div className="dv-meta">
                  {history.length} {history.length === 1 ? 'snapshot' : 'snapshots'} saved
                </div>
              </div>
              <button
                ref={restoreAllBtnRef}
                type="button"
                className="dv-btn dv-btn-brand"
                onClick={handleRestoreEntireForm}
                disabled={busy}
                autoFocus
              >
                <RestoreIcon size={14} />
                <span>Restore Entire Form ({fields.length})</span>
              </button>
            </div>

            <div className="dv-field-pills" role="tablist" aria-label="Captured form fields">
              {fields.map((field) => {
                const name =
                  field.payload.label ||
                  field.payload.name ||
                  field.payload.placeholder ||
                  `${field.kind} #${field.fingerprintMeta.fieldIndex + 1}`;
                const active = field.fieldKey === selectedFieldKey;
                return (
                  <button
                    key={field.fieldKey}
                    type="button"
                    role="tab"
                    aria-selected={active}
                    className={`dv-field-chip ${active ? 'active' : ''}`}
                    onClick={() => setSelectedFieldKey(field.fieldKey)}
                    title={name}
                  >
                    {name}
                  </button>
                );
              })}
            </div>

            {currentSnap ? (
              <div className="dv-scrubber-panel">
                <div className="dv-row">
                  <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                    <span className="dv-badge dv-badge-brand dv-num">
                      v{versionIndex + 1} / {fieldVersions.length}
                    </span>
                    <span className="dv-meta">{formatRelativeTime(currentSnap.createdAt)}</span>
                    {currentSnap.reason === 'pre-wipe' ? (
                      <span className="dv-badge dv-badge-warn">
                        <ShieldIcon size={12} />
                        <span>Pre-Wipe</span>
                      </span>
                    ) : null}
                    {currentSnap.fingerprintMeta.inShadowDom ? (
                      <span className="dv-badge">Shadow DOM</span>
                    ) : null}
                  </div>
                  <div className="dv-meta">
                    {currentSnap.wordCount}w · {currentSnap.charCount}c
                  </div>
                </div>

                {fieldVersions.length > 1 ? (
                  <input
                    type="range"
                    className="dv-slider"
                    min={0}
                    max={fieldVersions.length - 1}
                    value={versionIndex}
                    onChange={(e) => setVersionIndex(Number(e.target.value))}
                    aria-label="Snapshot timeline scrubber"
                  />
                ) : null}

                <div className="dv-row">
                  <span className="dv-meta">
                    {new Date(currentSnap.createdAt).toLocaleTimeString()}
                  </span>
                  {prevSnap ? (
                    <label className="dv-check-inline">
                      <input
                        type="checkbox"
                        checked={showDiff}
                        onChange={(e) => setShowDiff(e.target.checked)}
                      />
                      <span>Show diff</span>
                    </label>
                  ) : null}
                </div>

                <div className="dv-diff-box" data-testid="dv-snapshot-preview">
                  {diffSegments.map((seg, idx) => {
                    if (seg.type === 'added') {
                      return (
                        <ins key={idx} className="dv-diff-add" style={{ textDecoration: 'none' }}>
                          {seg.text}
                        </ins>
                      );
                    }
                    if (seg.type === 'removed') {
                      return (
                        <del key={idx} className="dv-diff-del">
                          {seg.text}
                        </del>
                      );
                    }
                    return <span key={idx}>{seg.text}</span>;
                  })}
                </div>

                <div className="dv-row">
                  <button type="button" className="dv-btn dv-btn-sm" onClick={handleCopy}>
                    <CopyIcon size={14} />
                    <span>Copy</span>
                  </button>
                  <button
                    type="button"
                    className="dv-btn dv-btn-primary dv-btn-sm"
                    onClick={handleRestoreSelected}
                    disabled={busy}
                  >
                    <RestoreIcon size={14} />
                    <span>Restore This Version</span>
                  </button>
                </div>
              </div>
            ) : null}
          </>
        )}
      </div>
    </dialog>
  );
}

export interface OverlayController {
  open: (focusFieldKey?: string, toast?: string) => void;
  notifyCount: (count: number) => void;
  showToast: (text: string, amber?: boolean, fieldKey?: string) => void;
  refreshIndicator: (show: boolean) => void;
  refreshInlineTrigger: (show: boolean) => void;
  setFocusedField: (target: InlineFieldTarget | null) => void;
  showReloadPrompt: (count: number, updatedAt: number, anchorElement: Element) => void;
  showAutofillPrompt: (count: number, anchorElement: Element) => void;
  showReviewPopup: (items: PendingReviewEntry[]) => void;
  dismissReloadPrompt: () => void;
  dismissReviewPopup: () => void;
  reloadDrafts: () => void;
}

export interface ContentOverlayHostProps {
  register: (ctrl: OverlayController) => void;
  siteHostname: string;
  loadPageDrafts: () => Promise<{
    locked: boolean;
    form: FormSnapshot | null;
    history: FieldSnapshot[];
    countForUrl: number;
  } | null>;
  onRestoreForm: (fields: FieldSnapshot[]) => Promise<string>;
  onRestoreField: (snapshot: FieldSnapshot) => Promise<string>;
  onFillProfileField: (element: Element, suggestion: ProfileSuggestion) => Promise<string>;
  onAutofillProfile: () => Promise<string>;
  onAcceptPendingReviews: (ids: string[]) => Promise<string>;
  onDismissPendingReviews: (ids: string[]) => Promise<void>;
  onNeverOnThisSite: () => Promise<void>;
  onUnlock: (passphrase: string) => Promise<boolean>;
}

const REVIEW_AUTO_CLOSE_MS = 12_000;

type PromptBannerState =
  | { mode: 'draft'; count: number; updatedAt: number; anchorElement: Element }
  | { mode: 'profile'; count: number; anchorElement: Element };

export function ContentOverlayHost({
  register,
  siteHostname,
  loadPageDrafts,
  onRestoreForm,
  onRestoreField,
  onFillProfileField,
  onAutofillProfile,
  onAcceptPendingReviews,
  onDismissPendingReviews,
  onNeverOnThisSite,
  onUnlock,
}: ContentOverlayHostProps): React.ReactElement {
  const [open, setOpen] = useState(false);
  const [locked, setLocked] = useState(false);
  const [form, setForm] = useState<FormSnapshot | null>(null);
  const [history, setHistory] = useState<FieldSnapshot[]>([]);
  const [countForUrl, setCountForUrl] = useState(0);
  const [focusFieldKey, setFocusFieldKey] = useState<string | undefined>(undefined);
  const [showIndicator, setShowIndicator] = useState(false);
  const [showInlineTrigger, setShowInlineTrigger] = useState(true);
  const [focusedField, setFocusedField] = useState<InlineFieldTarget | null>(null);
  const [promptBanner, setPromptBanner] = useState<PromptBannerState | null>(null);
  const [anchorPos, setAnchorPos] = useState<{ top: number; left: number } | null>(null);
  const inlineBarRef = useRef<HTMLDivElement | null>(null);
  const [reviewItems, setReviewItems] = useState<PendingReviewEntry[] | null>(null);
  const [selectedReviewIds, setSelectedReviewIds] = useState<Set<string>>(new Set());
  const [reviewPaused, setReviewPaused] = useState(false);
  const [reloadBusy, setReloadBusy] = useState(false);
  const [announcement, setAnnouncement] = useState('');
  const [toast, setToast] = useState<{ text: string; amber?: boolean; fieldKey?: string } | null>(
    null
  );
  const triggerToastRef = useRef<(text: string, amber?: boolean, fieldKey?: string) => void>(
    () => {}
  );

  const announce = (msg: string) => {
    setAnnouncement('');
    requestAnimationFrame(() => setAnnouncement(msg));
  };

  const refresh = async () => {
    const res = await loadPageDrafts();
    if (!res) return;
    setLocked(res.locked);
    setForm(res.form);
    setHistory(res.history);
    setCountForUrl(res.countForUrl);
  };

  useEffect(() => {
    let toastTimer: ReturnType<typeof setTimeout> | null = null;

    const triggerToast = (text: string, amber?: boolean, fieldKey?: string) => {
      setToast({ text, amber, fieldKey });
      announce(text);
      if (toastTimer) clearTimeout(toastTimer);
      toastTimer = setTimeout(() => setToast(null), 5500);
    };
    triggerToastRef.current = triggerToast;

    register({
      open: (fieldKey, toastText) => {
        setFocusFieldKey(fieldKey);
        setOpen(true);
        setPromptBanner(null);
        setFocusedField(null);
        void refresh();
        if (toastText) triggerToast(toastText);
      },
      notifyCount: (count) => setCountForUrl(count),
      showToast: triggerToast,
      refreshIndicator: (show) => setShowIndicator(show),
      refreshInlineTrigger: (show) => {
        setShowInlineTrigger(show);
        if (!show) setFocusedField(null);
      },
      setFocusedField: (target) => setFocusedField(target),
      showReloadPrompt: (count, updatedAt, anchorElement) => {
        if (count > 0 && anchorElement.isConnected) {
          setToast((prev) => (prev?.amber ? prev : null));
          setPromptBanner({ mode: 'draft', count, updatedAt, anchorElement });
          announce(`Saved draft ready for ${count} ${count === 1 ? 'field' : 'fields'}`);
        }
      },
      showAutofillPrompt: (count, anchorElement) => {
        if (count > 0 && anchorElement.isConnected) {
          setPromptBanner({ mode: 'profile', count, anchorElement });
          announce(`Profile ready for ${count} ${count === 1 ? 'field' : 'fields'}`);
        }
      },
      showReviewPopup: (items) => {
        if (items.length > 0) {
          setReviewPaused(false);
          setReviewItems(items);
          setSelectedReviewIds(new Set(items.map((item) => item.id)));
          setPromptBanner(null);
          setFocusedField(null);
          announce(
            `FormUndo found ${items.length} ${items.length === 1 ? 'item' : 'items'} to save to Profile`
          );
        }
      },
      dismissReloadPrompt: () => setPromptBanner(null),
      dismissReviewPopup: () => setReviewItems(null),
      reloadDrafts: () => {
        setPromptBanner(null);
        setFocusedField(null);
        void refresh();
      },
    });

    return () => {
      if (toastTimer) clearTimeout(toastTimer);
    };
  }, [register]);

  // Anchor the 1-line recovery/autofill bar directly beside the first recoverable/matched field
  useEffect(() => {
    if (!promptBanner || !promptBanner.anchorElement.isConnected) {
      setAnchorPos(null);
      return;
    }

    let rafId: number | null = null;
    const measure = () => {
      rafId = null;
      const el = promptBanner.anchorElement;
      if (!el.isConnected) {
        setAnchorPos(null);
        return;
      }
      const rect = el.getBoundingClientRect();
      if (
        rect.width < 4 ||
        rect.height < 4 ||
        rect.bottom < 0 ||
        rect.top > window.innerHeight ||
        rect.right < 0 ||
        rect.left > window.innerWidth
      ) {
        setAnchorPos(null);
        return;
      }
      const barHeight = 36;
      const barWidth = Math.min(
        inlineBarRef.current?.offsetWidth || 430,
        window.innerWidth - 16
      );

      // Avoid covering a preceding <label> directly above the field
      let labelRect: DOMRect | null = null;
      let labelTextRight = rect.left;
      let labelEl: Element | null = null;
      if (
        el instanceof HTMLInputElement ||
        el instanceof HTMLTextAreaElement ||
        el instanceof HTMLSelectElement
      ) {
        labelEl = el.labels?.[0] ?? null;
      }
      if (!labelEl && el.previousElementSibling?.tagName === 'LABEL') {
        labelEl = el.previousElementSibling;
      }
      if (labelEl) {
        labelRect = labelEl.getBoundingClientRect();
        // Block-level <label> stretches 100% width; estimate actual text right edge cleanly
        const textLen = (labelEl.textContent ?? '').trim().length;
        labelTextRight = Math.min(labelRect.right, labelRect.left + textLen * 8.5 + 12);
      }
      const hasLabelAbove = Boolean(
        labelRect &&
          labelRect.width > 0 &&
          labelRect.bottom <= rect.top + 6 &&
          labelRect.top >= rect.top - 40
      );

      let top: number;
      let left: number;
      if (hasLabelAbove && labelRect) {
        if (rect.right - labelTextRight >= barWidth + 12 && rect.top >= barHeight + 4) {
          // Fits cleanly on the right side of the label row with zero overlap on label or heading
          top = Math.round(rect.top - barHeight - 4);
          left = Math.round(rect.right - barWidth);
        } else if (rect.bottom + barHeight + 12 <= window.innerHeight) {
          // Sit cleanly directly below the field when label row is too narrow
          top = Math.round(rect.bottom + 6);
          left = Math.round(rect.left);
        } else {
          top = Math.round(Math.max(8, labelRect.top - barHeight - 6));
          left = Math.round(rect.left);
        }
      } else {
        top =
          rect.top >= barHeight + 8
            ? Math.round(rect.top - barHeight - 4)
            : Math.min(window.innerHeight - barHeight - 8, Math.round(rect.bottom + 6));
        left = Math.round(rect.left);
      }

      left = Math.max(8, Math.min(window.innerWidth - barWidth - 8, left));
      setAnchorPos({ top: Math.max(8, top), left });
    };

    const schedule = () => {
      if (rafId !== null) return;
      rafId = window.requestAnimationFrame(measure);
    };

    measure();
    window.addEventListener('scroll', schedule, true);
    window.addEventListener('resize', schedule);
    return () => {
      if (rafId !== null) window.cancelAnimationFrame(rafId);
      window.removeEventListener('scroll', schedule, true);
      window.removeEventListener('resize', schedule);
    };
  }, [promptBanner]);

  // Auto-close the post-submit save sheet after 12s (pauses on hover/focus); items stay safely in toolbar popup
  useEffect(() => {
    if (!reviewItems || reviewItems.length === 0 || reviewPaused || open) return;
    const timer = setTimeout(() => {
      setReviewItems(null);
      announce('Save sheet closed. Pending items remain in the FormUndo toolbar popup.');
    }, REVIEW_AUTO_CLOSE_MS);
    return () => clearTimeout(timer);
  }, [reviewItems, reviewPaused, open]);

  // Escape dismisses inline 1-line bar or save sheet (without discarding pending items)
  useEffect(() => {
    if (!promptBanner && !reviewItems) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      if (reviewItems) {
        setReviewItems(null);
      } else if (promptBanner) {
        setPromptBanner(null);
      }
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [promptBanner, reviewItems]);

  useEffect(() => {
    void refresh();
  }, []);

  const hasPreWipe = history.some((h) => h.reason === 'pre-wipe');

  const handleInlineRestore = async (snap: FieldSnapshot) => {
    const msg = await onRestoreField(snap);
    setFocusedField(null);
    setPromptBanner(null);
    triggerToastRef.current(msg);
    await refresh();
  };

  const handleInlineFillProfile = async (element: Element, suggestion: ProfileSuggestion) => {
    const msg = await onFillProfileField(element, suggestion);
    setFocusedField(null);
    setPromptBanner(null);
    triggerToastRef.current(msg);
  };

  const handleReloadRestoreAll = async (e: React.MouseEvent) => {
    if (!isTrustedClick(e)) return;
    if (reloadBusy) return;
    setReloadBusy(true);
    try {
      let targetFields = form?.fields ?? [];
      if (targetFields.length === 0) {
        const fresh = await loadPageDrafts();
        if (fresh) {
          setLocked(fresh.locked);
          setForm(fresh.form);
          setHistory(fresh.history);
          setCountForUrl(fresh.countForUrl);
          targetFields = fresh.form?.fields ?? [];
        }
      }
      if (targetFields.length === 0) {
        setPromptBanner(null);
        return;
      }
      const msg = await onRestoreForm(targetFields);
      setPromptBanner(null);
      setFocusedField(null);
      triggerToastRef.current(msg);
    } finally {
      setReloadBusy(false);
    }
  };

  const handleAutofillAll = async (e: React.MouseEvent) => {
    if (!isTrustedClick(e)) return;
    if (reloadBusy) return;
    setReloadBusy(true);
    try {
      const msg = await onAutofillProfile();
      setPromptBanner(null);
      setFocusedField(null);
      triggerToastRef.current(msg);
    } finally {
      setReloadBusy(false);
    }
  };

  const handleAcceptReviews = async (e: React.MouseEvent) => {
    if (!isTrustedClick(e)) return;
    if (reloadBusy || !reviewItems?.length) return;
    const checkedIds = reviewItems
      .filter((item) => selectedReviewIds.has(item.id))
      .map((item) => item.id);
    const uncheckedIds = reviewItems
      .filter((item) => !selectedReviewIds.has(item.id))
      .map((item) => item.id);
    if (checkedIds.length === 0) return;
    setReloadBusy(true);
    try {
      const msg = await onAcceptPendingReviews(checkedIds);
      if (uncheckedIds.length > 0) {
        await onDismissPendingReviews(uncheckedIds);
      }
      setReviewItems(null);
      setSelectedReviewIds(new Set());
      triggerToastRef.current(msg);
    } finally {
      setReloadBusy(false);
    }
  };

  const handleDismissReviews = async (e: React.MouseEvent, discard: boolean) => {
    if (!isTrustedClick(e)) return;
    if (!reviewItems?.length) {
      setReviewItems(null);
      return;
    }
    const ids = reviewItems.map((item) => item.id);
    setReviewItems(null);
    if (discard) {
      await onDismissPendingReviews(ids);
    }
  };

  const handleNeverSite = async (e?: React.MouseEvent) => {
    if (e && !isTrustedClick(e)) return;
    setPromptBanner(null);
    setReviewItems(null);
    setFocusedField(null);
    setOpen(false);
    await onNeverOnThisSite();
    announce(siteHostname ? `FormUndo disabled on ${siteHostname}` : 'FormUndo disabled on this site');
  };

  return (
    <div>
      <div className="dv-sr-only" role="status" aria-live="polite" aria-atomic="true">
        {announcement}
      </div>

      {showInlineTrigger && !open && !locked ? (
        <InlineFieldPopover
          target={focusedField}
          siteHostname={siteHostname}
          onRestore={handleInlineRestore}
          onFillProfile={handleInlineFillProfile}
          onOpenTimeline={(fieldKey) => {
            setFocusFieldKey(fieldKey);
            setOpen(true);
            setPromptBanner(null);
            setFocusedField(null);
            void refresh();
          }}
          onNeverOnThisSite={() => handleNeverSite()}
          onDismiss={() => setFocusedField(null)}
        />
      ) : null}

      {reviewItems && reviewItems.length > 0 && !open && !locked ? (
        <div
          className="dv-save-sheet"
          data-testid="dv-review-popup"
          data-autoclose-ms={REVIEW_AUTO_CLOSE_MS}
          role="dialog"
          aria-label="Save to FormUndo Profile"
          onMouseEnter={() => setReviewPaused(true)}
          onMouseLeave={() => setReviewPaused(false)}
          onFocus={() => setReviewPaused(true)}
          onBlur={() => setReviewPaused(false)}
        >
          <div className="dv-save-progress" aria-hidden="true">
            <div className="dv-save-progress-bar" />
          </div>
          <div className="dv-reload-head">
            <span className="dv-reload-title">
              <UserIcon size={16} />
              <span>Save to Profile?</span>
            </span>
            <button
              type="button"
              className="dv-btn dv-btn-ghost dv-btn-sm dv-icon-btn"
              aria-label="Dismiss review popup"
              title="Close — stays in toolbar popup"
              onClick={(e) => void handleDismissReviews(e, false)}
            >
              <CloseIcon size={14} />
            </button>
          </div>
          <div className="dv-meta">
            {reviewItems.length}{' '}
            {reviewItems.length === 1 ? 'suggestion' : 'suggestions'} ready for review · waits in
            toolbar if closed.
          </div>
          <div className="dv-review-list">
            {reviewItems.map((item) => {
              const checked = selectedReviewIds.has(item.id);
              const whyText = describeWhyProfileSaved(item);
              return (
                <div key={item.id} className="dv-review-row" style={{ alignItems: 'flex-start' }}>
                  <input
                    type="checkbox"
                    checked={checked}
                    aria-label={`Select ${item.label || item.fieldKey}`}
                    onChange={(e) => {
                      if (!isTrustedClick(e)) return;
                      setSelectedReviewIds((prev) => {
                        const next = new Set(prev);
                        if (e.target.checked) next.add(item.id);
                        else next.delete(item.id);
                        return next;
                      });
                    }}
                  />
                  <span className="dv-review-row-body">
                    <span className="dv-review-label">{item.label || item.fieldKey}</span>
                    <span className="dv-review-value">
                      {item.value.length > 100 ? `${item.value.slice(0, 97)}…` : item.value}
                    </span>
                    <span className="dv-meta" style={{ fontSize: 11, marginTop: 2 }}>
                      Why was this saved? {whyText}
                    </span>
                  </span>
                  <button
                    type="button"
                    className="dv-btn dv-btn-ghost dv-btn-sm"
                    data-testid="dv-wrong-field-btn"
                    title="Mark as wrong field and discard"
                    onClick={async (e) => {
                      if (!isTrustedClick(e)) return;
                      await onDismissPendingReviews([item.id]);
                      setReviewItems((prev) => {
                        const next = (prev ?? []).filter((entry) => entry.id !== item.id);
                        return next.length > 0 ? next : null;
                      });
                      setSelectedReviewIds((prev) => {
                        const next = new Set(prev);
                        next.delete(item.id);
                        return next;
                      });
                    }}
                  >
                    Wrong field
                  </button>
                </div>
              );
            })}
          </div>
          <div className="dv-reload-actions">
            <button
              type="button"
              className="dv-btn dv-btn-brand dv-btn-sm"
              aria-label="Save to Profile"
              disabled={reloadBusy || selectedReviewIds.size === 0}
              onClick={(e) => void handleAcceptReviews(e)}
            >
              <span>
                {reloadBusy
                  ? 'Saving…'
                  : selectedReviewIds.size === reviewItems.length
                    ? 'Save to Profile'
                    : `Save selected (${selectedReviewIds.size})`}
              </span>
            </button>
            <button
              type="button"
              className="dv-btn dv-btn-sm"
              disabled={reloadBusy}
              onClick={(e) => void handleDismissReviews(e, true)}
            >
              Discard
            </button>
          </div>
          <div className="dv-save-foot">
            <span className="dv-meta">Closes in 12s</span>
            <button
              type="button"
              className="dv-never-link"
              data-testid="dv-never-site-btn"
              onClick={(e) => void handleNeverSite(e)}
            >
              Never on this site
            </button>
          </div>
        </div>
      ) : null}

      {promptBanner && anchorPos && !open && !toast && !locked && !reviewItems ? (
        promptBanner.mode === 'draft' ? (
          <div
            ref={inlineBarRef}
            className="dv-inline-bar"
            data-testid="dv-reload-prompt"
            role="region"
            aria-label="FormUndo recovery"
            style={{ top: anchorPos.top, left: anchorPos.left }}
          >
            <span className="dv-inline-bar-label">
              <VaultLogoIcon size={15} />
              <span>Saved draft</span>
              <span className="dv-inline-bar-meta">
                · {promptBanner.count} {promptBanner.count === 1 ? 'field' : 'fields'}
              </span>
            </span>
            <button
              type="button"
              className="dv-btn dv-btn-brand dv-btn-sm"
              aria-label={`Restore all (${promptBanner.count})`}
              disabled={reloadBusy}
              onClick={(e) => void handleReloadRestoreAll(e)}
            >
              <RestoreIcon size={13} />
              <span>{reloadBusy ? 'Restoring…' : 'Restore'}</span>
            </button>
            <button
              type="button"
              className="dv-btn dv-btn-ghost dv-btn-sm"
              aria-label="Browse"
              onClick={(e) => {
                if (!isTrustedClick(e)) return;
                setOpen(true);
                setPromptBanner(null);
                setFocusedField(null);
                void refresh();
              }}
            >
              Browse
            </button>
            <button
              type="button"
              className="dv-btn dv-btn-ghost dv-btn-sm"
              aria-label="Dismiss recovery prompt"
              onClick={(e) => {
                if (!isTrustedClick(e)) return;
                setPromptBanner(null);
              }}
            >
              Dismiss
            </button>
            <button
              type="button"
              className="dv-never-link"
              data-testid="dv-never-site-btn"
              aria-label={siteHostname ? `Never on ${siteHostname}` : 'Never on this site'}
              onClick={(e) => void handleNeverSite(e)}
            >
              Never on this site
            </button>
          </div>
        ) : (
          <div
            ref={inlineBarRef}
            className="dv-inline-bar"
            data-testid="dv-autofill-prompt"
            role="region"
            aria-label="FormUndo profile autofill"
            style={{ top: anchorPos.top, left: anchorPos.left }}
          >
            <span className="dv-inline-bar-label">
              <VaultLogoIcon size={15} />
              <span>Autofill ready</span>
              <span className="dv-inline-bar-meta">
                · {promptBanner.count} {promptBanner.count === 1 ? 'field' : 'fields'} matched
              </span>
            </span>
            <button
              type="button"
              className="dv-btn dv-btn-brand dv-btn-sm"
              disabled={reloadBusy}
              onClick={(e) => void handleAutofillAll(e)}
            >
              <RestoreIcon size={13} />
              <span>
                {reloadBusy
                  ? 'Filling…'
                  : `Fill ${promptBanner.count} ${promptBanner.count === 1 ? 'field' : 'fields'}`}
              </span>
            </button>
            <button
              type="button"
              className="dv-btn dv-btn-ghost dv-btn-sm"
              aria-label="Dismiss autofill prompt"
              onClick={(e) => {
                if (!isTrustedClick(e)) return;
                setPromptBanner(null);
              }}
            >
              Dismiss
            </button>
            <button
              type="button"
              className="dv-never-link"
              data-testid="dv-never-site-btn"
              aria-label={siteHostname ? `Never on ${siteHostname}` : 'Never on this site'}
              onClick={(e) => void handleNeverSite(e)}
            >
              Never on this site
            </button>
          </div>
        )
      ) : null}

      {toast ? (
        <div className="dv-toast" role="status" aria-live="polite" data-testid="dv-toast">
          {toast.amber ? <ShieldIcon size={15} /> : <RestoreIcon size={15} />}
          <span style={{ flex: 1 }}>{toast.text}</span>
          {toast.fieldKey ? (
            <button
              type="button"
              className="dv-btn dv-btn-brand dv-btn-sm"
              onClick={(e) => {
                if (!isTrustedClick(e)) return;
                setFocusFieldKey(toast.fieldKey);
                setOpen(true);
                setToast(null);
                void refresh();
              }}
            >
              Recover
            </button>
          ) : null}
        </div>
      ) : null}

      {showIndicator && countForUrl > 0 && !open ? (
        <button
          type="button"
          className="dv-pill"
          data-testid="dv-floating-pill"
          onClick={(e) => {
            if (!isTrustedClick(e)) return;
            setOpen(true);
            void refresh();
          }}
          title="Open FormUndo (Alt+Shift+R)"
        >
          <VaultLogoIcon size={18} />
          <span className={`dv-pill-dot ${hasPreWipe ? 'amber' : ''}`} />
          <span>
            FormUndo · {countForUrl} {countForUrl === 1 ? 'snapshot' : 'snapshots'}
          </span>
        </button>
      ) : null}

      <TimeMachineOverlay
        open={open}
        locked={locked}
        form={form}
        history={history}
        initialFieldKey={focusFieldKey}
        onClose={() => setOpen(false)}
        onRestoreForm={onRestoreForm}
        onRestoreField={onRestoreField}
        onUnlock={onUnlock}
        onRefresh={refresh}
      />
    </div>
  );
}
