import React, { useEffect, useMemo, useRef, useState } from 'react';
import { computeWordDiff, formatRelativeTime } from '@/core/diff';
import type { ProfileSuggestion } from '@/core/semanticClassifier';
import type { FieldSnapshot, FormSnapshot, PendingReviewEntry } from '@/core/types';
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
  right: 16px;
  bottom: var(--dv-bottom-offset, 16px);
  z-index: 2147483645;
  display: flex;
  align-items: center;
  gap: 10px;
  background: var(--dv-surface);
  color: var(--dv-text);
  border: 1px solid var(--dv-border-strong);
  border-radius: var(--dv-radius-lg);
  padding: 10px 12px;
  font-family: var(--dv-font);
  font-size: 12.5px;
  box-shadow: var(--dv-shadow-md);
  max-width: 360px;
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
.dv-reload-prompt {
  position: fixed;
  right: 16px;
  bottom: var(--dv-bottom-offset, 16px);
  z-index: 2147483644;
  width: 320px;
  max-width: calc(100vw - 32px);
  background: var(--dv-surface);
  color: var(--dv-text);
  border: 1px solid var(--dv-border-strong);
  border-radius: var(--dv-radius-lg);
  padding: 12px 14px;
  box-shadow: var(--dv-shadow-lg);
  font-family: var(--dv-font);
  display: flex;
  flex-direction: column;
  gap: 10px;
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
  gap: 8px;
  font-size: 13px;
  font-weight: 600;
  color: var(--dv-text);
}
.dv-reload-actions {
  display: flex;
  align-items: center;
  gap: 8px;
}
.dv-reload-actions .dv-btn-brand {
  flex: 1;
}
.dv-review-popup {
  position: fixed;
  right: 16px;
  bottom: var(--dv-bottom-offset, 16px);
  z-index: 2147483646;
  width: 360px;
  max-width: calc(100vw - 32px);
  max-height: min(420px, calc(100vh - 80px));
  background: var(--dv-surface);
  color: var(--dv-text);
  border: 1px solid var(--dv-border-strong);
  border-radius: var(--dv-radius-lg);
  padding: 12px 14px;
  box-shadow: var(--dv-shadow-lg);
  font-family: var(--dv-font);
  display: flex;
  flex-direction: column;
  gap: 10px;
  overflow: hidden;
}
.dv-review-list {
  display: flex;
  flex-direction: column;
  gap: 8px;
  overflow: auto;
  padding-right: 2px;
}
.dv-review-row {
  display: flex;
  flex-direction: column;
  gap: 2px;
  padding: 8px 10px;
  border: 1px solid var(--dv-border);
  border-radius: var(--dv-radius-md);
  background: var(--dv-bg);
}
.dv-review-label {
  font-size: 11px;
  font-weight: 600;
  color: var(--dv-text-muted);
  text-transform: uppercase;
  letter-spacing: 0.02em;
}
.dv-review-value {
  font-size: 13px;
  color: var(--dv-text);
  word-break: break-word;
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
  showReloadPrompt: (count: number, updatedAt: number) => void;
  showAutofillPrompt: (count: number) => void;
  showReviewPopup: (items: PendingReviewEntry[]) => void;
  dismissReloadPrompt: () => void;
  dismissReviewPopup: () => void;
  reloadDrafts: () => void;
}

export interface ContentOverlayHostProps {
  register: (ctrl: OverlayController) => void;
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
  onUnlock: (passphrase: string) => Promise<boolean>;
}

type PromptBannerState =
  | { mode: 'draft'; count: number; updatedAt: number }
  | { mode: 'profile'; count: number };

export function ContentOverlayHost({
  register,
  loadPageDrafts,
  onRestoreForm,
  onRestoreField,
  onFillProfileField,
  onAutofillProfile,
  onAcceptPendingReviews,
  onDismissPendingReviews,
  onUnlock,
}: ContentOverlayHostProps): React.ReactElement {
  const [open, setOpen] = useState(false);
  const [locked, setLocked] = useState(false);
  const [form, setForm] = useState<FormSnapshot | null>(null);
  const [history, setHistory] = useState<FieldSnapshot[]>([]);
  const [countForUrl, setCountForUrl] = useState(0);
  const [focusFieldKey, setFocusFieldKey] = useState<string | undefined>(undefined);
  const [showIndicator, setShowIndicator] = useState(false);
  const [showInlineTrigger, setShowInlineTrigger] = useState(false);
  const [focusedField, setFocusedField] = useState<InlineFieldTarget | null>(null);
  const [promptBanner, setPromptBanner] = useState<PromptBannerState | null>(null);
  const [reviewItems, setReviewItems] = useState<PendingReviewEntry[] | null>(null);
  const [reloadBusy, setReloadBusy] = useState(false);
  const [toast, setToast] = useState<{ text: string; amber?: boolean; fieldKey?: string } | null>(
    null
  );
  const triggerToastRef = useRef<(text: string, amber?: boolean, fieldKey?: string) => void>(
    () => {}
  );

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
      showReloadPrompt: (count, updatedAt) => {
        if (count > 0) {
          setToast(null);
          setPromptBanner({ mode: 'draft', count, updatedAt });
        }
      },
      showAutofillPrompt: (count) => {
        if (count > 0) setPromptBanner({ mode: 'profile', count });
      },
      showReviewPopup: (items) => {
        if (items.length > 0) {
          setReviewItems(items);
          setPromptBanner(null);
          setFocusedField(null);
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
    setReloadBusy(true);
    try {
      const ids = reviewItems.map((item) => item.id);
      const msg = await onAcceptPendingReviews(ids);
      setReviewItems(null);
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

  const bottomOffset = showIndicator && countForUrl > 0 && !open ? '60px' : '16px';

  return (
    <div style={{ ['--dv-bottom-offset' as string]: bottomOffset }}>
      {showInlineTrigger && !open && !locked ? (
        <InlineFieldPopover
          target={focusedField}
          onRestore={handleInlineRestore}
          onFillProfile={handleInlineFillProfile}
          onOpenTimeline={(fieldKey) => {
            setFocusFieldKey(fieldKey);
            setOpen(true);
            setPromptBanner(null);
            setFocusedField(null);
            void refresh();
          }}
          onDismiss={() => setFocusedField(null)}
        />
      ) : null}

      {reviewItems && reviewItems.length > 0 && !open && !locked ? (
        <div
          className="dv-review-popup"
          data-testid="dv-review-popup"
          role="dialog"
          aria-label="Review profile suggestions"
        >
          <div className="dv-reload-head">
            <span className="dv-reload-title">
              <UserIcon size={18} />
              <span>Save to Profile?</span>
            </span>
            <button
              type="button"
              className="dv-btn dv-btn-ghost dv-btn-sm dv-icon-btn"
              aria-label="Dismiss review popup"
              onClick={(e) => void handleDismissReviews(e, false)}
            >
              <CloseIcon size={14} />
            </button>
          </div>
          <div className="dv-meta">
            {reviewItems.length}{' '}
            {reviewItems.length === 1 ? 'suggestion' : 'suggestions'} ready for review — nothing is
            saved until you confirm.
          </div>
          <div className="dv-review-list">
            {reviewItems.map((item) => (
              <div key={item.id} className="dv-review-row">
                <span className="dv-review-label">{item.label || item.fieldKey}</span>
                <span className="dv-review-value">
                  {item.value.length > 120 ? `${item.value.slice(0, 117)}…` : item.value}
                </span>
              </div>
            ))}
          </div>
          <div className="dv-reload-actions">
            <button
              type="button"
              className="dv-btn dv-btn-brand dv-btn-sm"
              disabled={reloadBusy}
              onClick={(e) => void handleAcceptReviews(e)}
            >
              <span>{reloadBusy ? 'Saving…' : 'Save to Profile'}</span>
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
        </div>
      ) : null}

      {promptBanner && !open && !toast && !locked && !reviewItems ? (
        promptBanner.mode === 'draft' ? (
          <div
            className="dv-reload-prompt"
            data-testid="dv-reload-prompt"
            role="region"
            aria-label="FormUndo recovery"
          >
            <div className="dv-reload-head">
              <span className="dv-reload-title">
                <VaultLogoIcon size={18} />
                <span>Saved form found</span>
              </span>
              <button
                type="button"
                className="dv-btn dv-btn-ghost dv-btn-sm dv-icon-btn"
                aria-label="Dismiss recovery prompt"
                onClick={() => setPromptBanner(null)}
              >
                <CloseIcon size={14} />
              </button>
            </div>
            <div className="dv-meta">
              {promptBanner.count} {promptBanner.count === 1 ? 'field' : 'fields'} ready ·{' '}
              {formatRelativeTime(promptBanner.updatedAt)}
            </div>
            <div className="dv-reload-actions">
              <button
                type="button"
                className="dv-btn dv-btn-brand dv-btn-sm"
                disabled={reloadBusy}
                onClick={(e) => void handleReloadRestoreAll(e)}
              >
                <RestoreIcon size={14} />
                <span>
                  {reloadBusy ? 'Restoring…' : `Restore all (${promptBanner.count})`}
                </span>
              </button>
              <button
                type="button"
                className="dv-btn dv-btn-sm"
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
            </div>
          </div>
        ) : (
          <div
            className="dv-reload-prompt"
            data-testid="dv-autofill-prompt"
            role="region"
            aria-label="FormUndo profile autofill"
          >
            <div className="dv-reload-head">
              <span className="dv-reload-title">
                <VaultLogoIcon size={18} />
                <span>Autofill ready</span>
              </span>
              <button
                type="button"
                className="dv-btn dv-btn-ghost dv-btn-sm dv-icon-btn"
                aria-label="Dismiss autofill prompt"
                onClick={() => setPromptBanner(null)}
              >
                <CloseIcon size={14} />
              </button>
            </div>
            <div className="dv-meta">
              {promptBanner.count} {promptBanner.count === 1 ? 'field' : 'fields'} matched from
              Profile
            </div>
            <div className="dv-reload-actions">
              <button
                type="button"
                className="dv-btn dv-btn-brand dv-btn-sm"
                disabled={reloadBusy}
                onClick={(e) => void handleAutofillAll(e)}
              >
                <RestoreIcon size={14} />
                <span>
                  {reloadBusy
                    ? 'Filling…'
                    : `Fill ${promptBanner.count} ${promptBanner.count === 1 ? 'field' : 'fields'}`}
                </span>
              </button>
              <button
                type="button"
                className="dv-btn dv-btn-sm"
                onClick={(e) => {
                  if (!isTrustedClick(e)) return;
                  setPromptBanner(null);
                }}
              >
                Dismiss
              </button>
            </div>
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
