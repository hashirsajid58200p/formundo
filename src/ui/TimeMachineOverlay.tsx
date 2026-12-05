import React, { useEffect, useMemo, useRef, useState } from 'react';
import { computeWordDiff, formatRelativeTime } from '@/core/diff';
import type { FieldSnapshot, FormSnapshot, VaultTheme } from '@/core/types';
import {
  CloseIcon,
  CopyIcon,
  LockIcon,
  RestoreIcon,
  ShieldIcon,
  VaultLogoIcon,
} from './Icons';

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
  right: 18px;
  bottom: 18px;
  z-index: 2147483640;
  display: inline-flex;
  align-items: center;
  gap: 8px;
  background: var(--dv-surface);
  color: var(--dv-text);
  border: 1px solid var(--dv-border-strong);
  border-radius: 9999px;
  padding: 7px 14px 7px 9px;
  font-family: var(--dv-font);
  font-size: 12.5px;
  font-weight: 500;
  box-shadow: 0 12px 32px rgba(0, 0, 0, 0.32);
  cursor: pointer;
  transition: transform 140ms ease, border-color 140ms ease, background 140ms ease;
}
.dv-pill:hover {
  transform: translateY(-1px);
  border-color: var(--dv-brand);
  background: var(--dv-surface-2);
}
.dv-pill-dot {
  width: 8px;
  height: 8px;
  border-radius: 9999px;
  background: var(--dv-brand);
}
.dv-pill-dot.amber {
  background: var(--dv-amber);
}
.dv-toast {
  position: fixed;
  right: 18px;
  bottom: 64px;
  z-index: 2147483645;
  display: flex;
  align-items: center;
  gap: 10px;
  background: var(--dv-surface);
  color: var(--dv-text);
  border: 1px solid var(--dv-border-strong);
  border-radius: 16px;
  padding: 10px 14px;
  font-family: var(--dv-font);
  font-size: 12.5px;
  box-shadow: 0 14px 36px rgba(0, 0, 0, 0.42);
  max-width: 360px;
}
dialog.dv-dialog {
  padding: 0;
  margin: auto 18px auto auto;
  border: 1px solid var(--dv-border-strong);
  border-radius: 20px;
  background: var(--dv-bg);
  color: var(--dv-text);
  width: min(530px, calc(100vw - 32px));
  max-height: calc(100vh - 32px);
  overflow: hidden;
  box-shadow: 0 24px 64px rgba(0, 0, 0, 0.56);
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
  background: rgba(17, 17, 18, 0.62);
  backdrop-filter: blur(6px);
  overflow: hidden;
  overscroll-behavior: contain;
}
.dv-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 14px 18px;
  border-bottom: 1px solid var(--dv-border);
  background: var(--dv-surface);
}
.dv-head-title {
  display: flex;
  align-items: center;
  gap: 9px;
  margin: 0;
  font-size: 15px;
  font-weight: 600;
  letter-spacing: -0.02em;
}
.dv-brand-accent {
  color: var(--dv-brand);
}
.dv-body {
  padding: 18px;
  overflow-y: auto;
  display: flex;
  flex-direction: column;
  gap: 14px;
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
  padding: 6px 12px;
  border-radius: 9999px;
  border: 1px solid var(--dv-border);
  background: var(--dv-surface);
  color: var(--dv-text-secondary);
  font-size: 12px;
  font-weight: 500;
  max-width: 220px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  transition: background 120ms ease, color 120ms ease, border-color 120ms ease;
}
.dv-field-chip:hover {
  border-color: var(--dv-border-strong);
  color: var(--dv-text);
}
.dv-field-chip.active {
  background: var(--dv-brand);
  color: #ffffff;
  border-color: transparent;
  font-weight: 600;
}
.dv-meta {
  font-size: 12px;
  color: var(--dv-text-secondary);
}
.dv-scrubber-panel {
  background: var(--dv-surface);
  border: 1px solid var(--dv-border);
  border-radius: 16px;
  padding: 14px;
  display: flex;
  flex-direction: column;
  gap: 11px;
}
.dv-status-banner {
  padding: 9px 14px;
  border-radius: 12px;
  font-size: 12.5px;
  border: 1px solid var(--dv-brand-border);
  background: var(--dv-feature-tint);
  color: var(--dv-text);
}
.dv-error-banner {
  padding: 9px 14px;
  border-radius: 12px;
  font-size: 12.5px;
  border: 1px solid rgba(251, 113, 133, 0.35);
  background: var(--dv-rose-bg);
  color: var(--dv-rose);
}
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

  const handleRestoreEntireForm = async () => {
    if (!fields.length || busy) return;
    setBusy(true);
    try {
      const msg = await onRestoreForm(fields);
      setStatusMsg(msg);
    } finally {
      setBusy(false);
    }
  };

  const handleRestoreSelected = async () => {
    if (!currentSnap || busy) return;
    setBusy(true);
    try {
      const msg = await onRestoreField(currentSnap);
      setStatusMsg(msg);
    } finally {
      setBusy(false);
    }
  };

  const handleCopy = async () => {
    if (!currentSnap) return;
    try {
      await navigator.clipboard.writeText(currentSnap.payload.value);
      setStatusMsg('Copied snapshot to clipboard');
    } catch {
      setStatusMsg('Clipboard permission blocked on this page');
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
        setUnlockError('Incorrect vault passphrase.');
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
          <VaultLogoIcon size={22} />
          <span>
            Form<span className="dv-brand-accent">Undo</span>
          </span>
          <span className="dv-badge">Alt+Shift+R</span>
        </h1>
        <button
          type="button"
          className="dv-btn dv-btn-ghost dv-icon-btn"
          aria-label="Close FormUndo"
          onClick={() => dialogRef.current?.close()}
        >
          <CloseIcon size={15} />
        </button>
      </header>

      <div className="dv-body">
        {statusMsg && <div className="dv-status-banner">{statusMsg}</div>}

        {locked ? (
          <form onSubmit={handleUnlockSubmit} className="dv-scrubber-panel">
            <div className="dv-row">
              <strong style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                <LockIcon size={15} /> Vault Locked
              </strong>
              <span className="dv-badge dv-badge-brand">AES-256-GCM</span>
            </div>
            <p className="dv-meta" style={{ margin: 0 }}>
              Enter your passphrase to decrypt and restore drafts on this page.
            </p>
            <input
              type="password"
              className="dv-input"
              placeholder="Vault passphrase"
              value={passphrase}
              onChange={(e) => setPassphrase(e.target.value)}
              autoFocus
            />
            {unlockError && <div className="dv-error-banner">{unlockError}</div>}
            <button type="submit" className="dv-btn dv-btn-primary" disabled={busy || !passphrase}>
              {busy ? 'Decrypting...' : 'Unlock Vault'}
            </button>
          </form>
        ) : fields.length === 0 ? (
          <div className="dv-scrubber-panel">
            <strong>No drafts saved on this page yet</strong>
            <p className="dv-meta" style={{ margin: 0 }}>
              Start typing in any non-sensitive form field or rich-text editor. FormUndo backs up
              locally after 1.2s of idle time and automatically freezes accidental wipes.
            </p>
          </div>
        ) : (
          <>
            <div className="dv-row">
              <div>
                <div style={{ fontWeight: 600, fontSize: 13.5 }}>
                  {fields.length} recoverable {fields.length === 1 ? 'field' : 'fields'}
                </div>
                <div className="dv-meta">
                  {history.length} encrypted {history.length === 1 ? 'snapshot' : 'snapshots'} on
                  this page
                </div>
              </div>
              <button
                type="button"
                className="dv-btn dv-btn-primary"
                onClick={handleRestoreEntireForm}
                disabled={busy}
                autoFocus
              >
                <RestoreIcon size={14} />
                Restore Entire Form ({fields.length})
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

            {currentSnap && (
              <div className="dv-scrubber-panel">
                <div className="dv-row">
                  <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                    <span className="dv-badge dv-badge-brand">
                      Version {versionIndex + 1} / {fieldVersions.length}
                    </span>
                    <span className="dv-meta">{formatRelativeTime(currentSnap.createdAt)}</span>
                    {currentSnap.reason === 'pre-wipe' && (
                      <span className="dv-badge dv-badge-amber">
                        <ShieldIcon size={12} /> Pre-Wipe Shield
                      </span>
                    )}
                    {currentSnap.fingerprintMeta.inShadowDom && (
                      <span className="dv-badge">Shadow DOM</span>
                    )}
                  </div>
                  <div className="dv-meta">
                    {currentSnap.wordCount}w · {currentSnap.charCount}c
                  </div>
                </div>

                {fieldVersions.length > 1 && (
                  <label style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                    <span className="dv-meta">Scrub snapshot timeline</span>
                    <input
                      type="range"
                      className="dv-slider"
                      min={0}
                      max={fieldVersions.length - 1}
                      value={versionIndex}
                      onChange={(e) => setVersionIndex(Number(e.target.value))}
                      aria-label="Snapshot timeline scrubber"
                    />
                  </label>
                )}

                <div className="dv-row">
                  <span className="dv-meta">
                    {new Date(currentSnap.createdAt).toLocaleTimeString()}
                  </span>
                  {prevSnap && (
                    <label
                      style={{
                        display: 'inline-flex',
                        alignItems: 'center',
                        gap: 6,
                        fontSize: 12,
                        color: 'var(--dv-text-secondary)',
                        cursor: 'pointer',
                      }}
                    >
                      <input
                        type="checkbox"
                        checked={showDiff}
                        onChange={(e) => setShowDiff(e.target.checked)}
                      />
                      Highlight diff vs previous
                    </label>
                  )}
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
                  <button type="button" className="dv-btn" onClick={handleCopy}>
                    <CopyIcon size={14} /> Copy Text
                  </button>
                  <button
                    type="button"
                    className="dv-btn dv-btn-brand"
                    onClick={handleRestoreSelected}
                    disabled={busy}
                  >
                    <RestoreIcon size={14} /> Restore This Version
                  </button>
                </div>
              </div>
            )}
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
  refreshTheme: (theme: VaultTheme) => void;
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
  onUnlock: (passphrase: string) => Promise<boolean>;
}

export function ContentOverlayHost({
  register,
  loadPageDrafts,
  onRestoreForm,
  onRestoreField,
  onUnlock,
}: ContentOverlayHostProps): React.ReactElement {
  const [open, setOpen] = useState(false);
  const [locked, setLocked] = useState(false);
  const [form, setForm] = useState<FormSnapshot | null>(null);
  const [history, setHistory] = useState<FieldSnapshot[]>([]);
  const [countForUrl, setCountForUrl] = useState(0);
  const [focusFieldKey, setFocusFieldKey] = useState<string | undefined>(undefined);
  const [showIndicator, setShowIndicator] = useState(true);
  const [theme, setTheme] = useState<VaultTheme>('dark');
  const [toast, setToast] = useState<{ text: string; amber?: boolean; fieldKey?: string } | null>(
    null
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

    register({
      open: (fieldKey, toastText) => {
        setFocusFieldKey(fieldKey);
        setOpen(true);
        void refresh();
        if (toastText) triggerToast(toastText);
      },
      notifyCount: (count) => setCountForUrl(count),
      showToast: triggerToast,
      refreshIndicator: (show) => setShowIndicator(show),
      refreshTheme: (nextTheme) => setTheme(nextTheme),
      reloadDrafts: () => {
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

  return (
    <div data-theme={theme}>
      {toast && (
        <div className="dv-toast" role="status" aria-live="polite" data-testid="dv-toast">
          {toast.amber ? <ShieldIcon size={15} /> : <RestoreIcon size={15} />}
          <span style={{ flex: 1 }}>{toast.text}</span>
          {toast.fieldKey && (
            <button
              type="button"
              className="dv-btn dv-btn-brand"
              style={{ padding: '5px 10px', fontSize: 11.5 }}
              onClick={() => {
                setFocusFieldKey(toast.fieldKey);
                setOpen(true);
                setToast(null);
                void refresh();
              }}
            >
              Recover
            </button>
          )}
        </div>
      )}

      {showIndicator && countForUrl > 0 && !open && (
        <button
          type="button"
          className="dv-pill"
          data-testid="dv-floating-pill"
          onClick={() => {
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
      )}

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
