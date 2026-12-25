import React, { useEffect, useMemo, useState } from 'react';
import { formatRelativeTime } from '@/core/diff';
import type { ProfileSuggestion } from '@/core/semanticClassifier';
import type { FieldSnapshot } from '@/core/types';
import { CheckIcon, CloseIcon, CopyIcon, HistoryIcon, VaultLogoIcon } from './Icons';

export interface InlineFieldTarget {
  element: Element;
  fieldKey?: string;
  label: string;
  versions: FieldSnapshot[];
  profileSuggestions?: ProfileSuggestion[];
}

export interface InlineFieldPopoverProps {
  target: InlineFieldTarget | null;
  siteHostname?: string;
  onRestore: (snap: FieldSnapshot) => Promise<void>;
  onFillProfile: (element: Element, suggestion: ProfileSuggestion) => Promise<void>;
  onOpenTimeline: (fieldKey: string) => void;
  onNeverOnThisSite?: () => Promise<void>;
  onDismiss: () => void;
}

interface TriggerCoords {
  top: number;
  left: number;
  bottom: number;
  right: number;
}

export const INLINE_POPOVER_STYLES = `
.dv-inline-trigger {
  position: fixed;
  z-index: 2147483641;
  width: 24px;
  height: 24px;
  padding: 0;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  border-radius: 6px;
  border: 1px solid var(--dv-border-strong);
  background: var(--dv-surface);
  box-shadow: var(--dv-shadow-sm);
  cursor: pointer;
  transition: border-color 140ms ease, background-color 140ms ease, transform 120ms ease;
}
.dv-inline-trigger:hover {
  border-color: var(--dv-brand);
  background: var(--dv-bg);
}
.dv-inline-trigger:active {
  transform: scale(0.95);
}
.dv-inline-trigger-dot {
  position: absolute;
  top: -2px;
  right: -2px;
  width: 6px;
  height: 6px;
  border-radius: 9999px;
  background: var(--dv-brand);
  border: 1px solid var(--dv-surface);
}
.dv-inline-popover {
  position: fixed;
  z-index: 2147483643;
  width: 304px;
  max-width: calc(100vw - 16px);
  background: var(--dv-surface);
  color: var(--dv-text);
  border: 1px solid var(--dv-border-strong);
  border-radius: var(--dv-radius-lg);
  box-shadow: var(--dv-shadow-lg);
  font-family: var(--dv-font);
  overflow: hidden;
}
.dv-inline-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  padding: 10px 12px;
  border-bottom: 1px solid var(--dv-border);
  background: var(--dv-bg);
}
.dv-inline-title {
  font-size: 12.5px;
  font-weight: 600;
  color: var(--dv-text);
  font-variant-numeric: tabular-nums;
}
.dv-inline-list {
  max-height: 256px;
  overflow-y: auto;
  display: flex;
  flex-direction: column;
}
.dv-inline-item {
  display: flex;
  flex-direction: column;
  gap: 6px;
  padding: 10px 12px;
}
.dv-inline-item + .dv-inline-item {
  border-top: 1px solid var(--dv-border);
}
.dv-inline-item-meta {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  font-size: 11px;
  color: var(--dv-text-muted);
  font-variant-numeric: tabular-nums;
}
.dv-inline-preview {
  font-size: 12px;
  line-height: 1.45;
  color: var(--dv-text-secondary);
  display: -webkit-box;
  -webkit-line-clamp: 2;
  -webkit-box-orient: vertical;
  overflow: hidden;
  word-break: break-word;
}
.dv-inline-item-actions {
  display: flex;
  align-items: center;
  justify-content: flex-end;
  gap: 6px;
}
.dv-inline-foot {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  padding: 8px 12px;
  border-top: 1px solid var(--dv-border);
  background: var(--dv-bg);
}
.dv-inline-field-name {
  font-size: 11px;
  color: var(--dv-text-muted);
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.dv-inline-link {
  flex: 0 0 auto;
  display: inline-flex;
  align-items: center;
  gap: 5px;
  border: 0;
  background: transparent;
  padding: 2px 4px;
  font-size: 12px;
  font-weight: 500;
  color: var(--dv-brand);
  border-radius: var(--dv-radius-sm);
  cursor: pointer;
}
.dv-inline-link:hover {
  background: var(--dv-brand-soft);
}
.dv-inline-never {
  flex: 0 0 auto;
  border: 0;
  background: transparent;
  padding: 2px 4px;
  font-size: 11px;
  color: var(--dv-text-muted);
  border-radius: var(--dv-radius-sm);
  cursor: pointer;
}
.dv-inline-never:hover {
  color: var(--dv-danger);
  background: var(--dv-danger-bg);
}
`;

export function InlineFieldPopover({
  target,
  siteHostname,
  onRestore,
  onFillProfile,
  onOpenTimeline,
  onNeverOnThisSite,
  onDismiss,
}: InlineFieldPopoverProps): React.ReactElement | null {
  const [coords, setCoords] = useState<TriggerCoords | null>(null);
  const [popoverOpen, setPopoverOpen] = useState(false);
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const popoverRef = React.useRef<HTMLDivElement | null>(null);

  const recentVersions = useMemo(() => {
    if (!target) return [];
    return [...target.versions].sort((a, b) => b.createdAt - a.createdAt).slice(0, 5);
  }, [target]);

  const dedupedProfileSuggestions = useMemo(() => {
    const raw = target?.profileSuggestions ?? [];
    if (raw.length === 0) return [];
    const draftValues = new Set(recentVersions.map((v) => v.payload.value.trim().toLowerCase()));
    return raw.filter((s) => !draftValues.has(s.value.trim().toLowerCase())).slice(0, 4);
  }, [target, recentVersions]);

  useEffect(() => {
    setPopoverOpen(false);
    setBusyKey(null);
    setCopiedKey(null);
  }, [target?.fieldKey, target?.element]);

  useEffect(() => {
    if (!target || !target.element.isConnected) {
      setCoords(null);
      return;
    }

    let rafId: number | null = null;

    const measure = () => {
      rafId = null;
      if (!target.element.isConnected) {
        setCoords(null);
        return;
      }
      const rect = target.element.getBoundingClientRect();
      if (
        rect.width < 24 ||
        rect.height < 20 ||
        rect.bottom < 0 ||
        rect.top > window.innerHeight ||
        rect.right < 0 ||
        rect.left > window.innerWidth
      ) {
        setCoords(null);
        return;
      }

      const left = Math.min(window.innerWidth - 30, Math.max(4, Math.round(rect.right - 30)));
      const rawTop =
        rect.height > 48
          ? Math.round(rect.top + 8)
          : Math.round(rect.top + (rect.height - 24) / 2);
      const top = Math.max(4, Math.min(window.innerHeight - 28, rawTop));

      setCoords({
        top,
        left,
        bottom: top + 24,
        right: left + 24,
      });
    };

    const scheduleMeasure = () => {
      if (rafId !== null) return;
      rafId = window.requestAnimationFrame(measure);
    };

    measure();
    window.addEventListener('scroll', scheduleMeasure, true);
    window.addEventListener('resize', scheduleMeasure);

    return () => {
      if (rafId !== null) window.cancelAnimationFrame(rafId);
      window.removeEventListener('scroll', scheduleMeasure, true);
      window.removeEventListener('resize', scheduleMeasure);
    };
  }, [target]);

  useEffect(() => {
    if (!target) return;

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (popoverOpen) {
          e.stopPropagation();
          setPopoverOpen(false);
          if (target.element instanceof HTMLElement) {
            target.element.focus();
          }
        } else {
          onDismiss();
        }
        return;
      }

      if (!popoverOpen && e.altKey && e.key === 'ArrowDown') {
        e.preventDefault();
        e.stopPropagation();
        setPopoverOpen(true);
        requestAnimationFrame(() => {
          const firstBtn = popoverRef.current?.querySelector<HTMLButtonElement>(
            '[data-dv-popover-action="true"]:not(:disabled)'
          );
          firstBtn?.focus();
        });
        return;
      }

      if (popoverOpen && (e.key === 'ArrowDown' || e.key === 'ArrowUp')) {
        const container = popoverRef.current;
        if (!container) return;
        const buttons = Array.from(
          container.querySelectorAll<HTMLButtonElement>('[data-dv-popover-action="true"]:not(:disabled)')
        );
        if (buttons.length === 0) return;
        e.preventDefault();
        e.stopPropagation();
        const root = container.getRootNode() as Document | ShadowRoot;
        const active = root.activeElement as HTMLButtonElement | null;
        const currentIdx = active ? buttons.indexOf(active) : -1;
        const nextIdx =
          e.key === 'ArrowDown'
            ? (currentIdx + 1 + buttons.length) % buttons.length
            : (currentIdx - 1 + buttons.length) % buttons.length;
        buttons[nextIdx]?.focus();
      }
    };

    const handlePointerDown = (e: PointerEvent) => {
      const path = typeof e.composedPath === 'function' ? e.composedPath() : [];
      const insideUi = path.some(
        (node) => node instanceof Element && node.getAttribute('data-formundo-ui') === 'true'
      );
      if (insideUi) return;

      const insideTarget = path.includes(target.element);
      if (!insideTarget) {
        setPopoverOpen(false);
        onDismiss();
      }
    };

    window.addEventListener('keydown', handleKeyDown, true);
    window.addEventListener('pointerdown', handlePointerDown, true);
    return () => {
      window.removeEventListener('keydown', handleKeyDown, true);
      window.removeEventListener('pointerdown', handlePointerDown, true);
    };
  }, [target, popoverOpen, onDismiss]);

  useEffect(() => {
    if (!copiedKey) return;
    const t = setTimeout(() => setCopiedKey(null), 1500);
    return () => clearTimeout(t);
  }, [copiedKey]);

  const totalItems = recentVersions.length + dedupedProfileSuggestions.length;
  if (!target || !coords || totalItems === 0) {
    return null;
  }

  const placeBelow = coords.bottom + 260 <= window.innerHeight;
  const popoverLeft = Math.max(8, Math.min(window.innerWidth - 312, coords.right - 304));
  const popoverPosition: React.CSSProperties = placeBelow
    ? { top: coords.bottom + 6, left: popoverLeft }
    : { bottom: window.innerHeight - coords.top + 6, left: popoverLeft };

  const isTrustedEvent = (e: React.SyntheticEvent | Event): boolean => {
    const native = 'nativeEvent' in e && e.nativeEvent ? e.nativeEvent : e;
    return native.isTrusted === true;
  };

  const handleCopyValue = async (e: React.MouseEvent, key: string, value: string) => {
    if (!isTrustedEvent(e)) return;
    try {
      await navigator.clipboard.writeText(value);
      setCopiedKey(key);
    } catch {
      // Clipboard blocked on page
    }
  };

  const handleRestoreClick = async (e: React.MouseEvent, snap: FieldSnapshot) => {
    if (!isTrustedEvent(e)) return;
    if (busyKey) return;
    setBusyKey(snap.id);
    try {
      await onRestore(snap);
      setPopoverOpen(false);
    } finally {
      setBusyKey(null);
    }
  };

  const handleFillProfileClick = async (
    e: React.MouseEvent,
    key: string,
    suggestion: ProfileSuggestion
  ) => {
    if (!isTrustedEvent(e)) return;
    if (busyKey) return;
    setBusyKey(key);
    try {
      await onFillProfile(target.element, suggestion);
      setPopoverOpen(false);
    } finally {
      setBusyKey(null);
    }
  };

  const headerTitle =
    recentVersions.length > 0
      ? `Saved drafts (${target.versions.length})`
      : `Profile suggestions (${dedupedProfileSuggestions.length})`;

  return (
    <>
      <button
        type="button"
        tabIndex={-1}
        className="dv-inline-trigger"
        data-testid="dv-inline-trigger"
        aria-label={
          recentVersions.length > 0
            ? 'Show saved drafts (Alt+Down)'
            : 'Show profile suggestions (Alt+Down)'
        }
        aria-expanded={popoverOpen}
        title={
          recentVersions.length > 0
            ? 'Show saved drafts (Alt+Down)'
            : 'Fill from Profile (Alt+Down)'
        }
        style={{ top: coords.top, left: coords.left }}
        onMouseDown={(e) => e.preventDefault()}
        onClick={(e) => {
          if (!isTrustedEvent(e)) return;
          e.preventDefault();
          e.stopPropagation();
          setPopoverOpen((prev) => !prev);
        }}
      >
        <VaultLogoIcon size={15} />
        <span className="dv-inline-trigger-dot" aria-hidden="true" />
      </button>

      {popoverOpen ? (
        <div
          ref={popoverRef}
          className="dv-inline-popover"
          data-testid="dv-inline-popover"
          role="dialog"
          aria-label={`Suggestions for ${target.label || 'field'}`}
          style={popoverPosition}
          onMouseDown={(e) => e.preventDefault()}
        >
          <div className="dv-inline-head">
            <span className="dv-inline-title">{headerTitle}</span>
            <button
              type="button"
              className="dv-btn dv-btn-ghost dv-btn-sm dv-icon-btn"
              aria-label="Close suggestions"
              onClick={() => setPopoverOpen(false)}
            >
              <CloseIcon size={14} />
            </button>
          </div>

          <div className="dv-inline-list">
            {recentVersions.map((snap) => (
              <div key={snap.id} className="dv-inline-item">
                <div className="dv-inline-item-meta">
                  <span>{formatRelativeTime(snap.createdAt)}</span>
                  <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                    {snap.reason === 'pre-wipe' ? (
                      <span className="dv-badge dv-badge-warn">Pre-wipe</span>
                    ) : null}
                    <span>{snap.wordCount}w</span>
                  </span>
                </div>
                <div className="dv-inline-preview">{snap.payload.value}</div>
                <div className="dv-inline-item-actions">
                  <button
                    type="button"
                    className="dv-btn dv-btn-ghost dv-btn-sm dv-icon-btn"
                    aria-label="Copy draft"
                    title="Copy"
                    onClick={(e) => void handleCopyValue(e, snap.id, snap.payload.value)}
                  >
                    {copiedKey === snap.id ? <CheckIcon size={14} /> : <CopyIcon size={14} />}
                  </button>
                  <button
                    type="button"
                    className="dv-btn dv-btn-brand dv-btn-sm"
                    data-dv-popover-action="true"
                    disabled={busyKey !== null}
                    onClick={(e) => void handleRestoreClick(e, snap)}
                  >
                    {busyKey === snap.id ? 'Restoring…' : 'Restore'}
                  </button>
                </div>
              </div>
            ))}

            {dedupedProfileSuggestions.map((suggestion, idx) => {
              const key = `profile:${suggestion.fieldKey}:${idx}`;
              return (
                <div key={key} className="dv-inline-item">
                  <div className="dv-inline-item-meta">
                    <span className="dv-badge dv-badge-brand">Profile</span>
                    <span>{suggestion.label}</span>
                  </div>
                  <div className="dv-inline-preview">{suggestion.value}</div>
                  <div className="dv-inline-item-actions">
                    <button
                      type="button"
                      className="dv-btn dv-btn-ghost dv-btn-sm dv-icon-btn"
                      aria-label="Copy value"
                      title="Copy"
                      onClick={(e) => void handleCopyValue(e, key, suggestion.value)}
                    >
                      {copiedKey === key ? <CheckIcon size={14} /> : <CopyIcon size={14} />}
                    </button>
                    <button
                      type="button"
                      className="dv-btn dv-btn-brand dv-btn-sm"
                      data-dv-popover-action="true"
                      disabled={busyKey !== null}
                      onClick={(e) => void handleFillProfileClick(e, key, suggestion)}
                    >
                      {busyKey === key ? 'Filling…' : 'Fill'}
                    </button>
                  </div>
                </div>
              );
            })}
          </div>

          <div className="dv-inline-foot">
            <span className="dv-inline-field-name" title={target.label || 'Field'}>
              {target.label || 'Field'}
            </span>
            <div style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
              {onNeverOnThisSite ? (
                <button
                  type="button"
                  className="dv-inline-never"
                  data-testid="dv-never-site-btn"
                  aria-label={
                    siteHostname ? `Never on ${siteHostname}` : 'Never on this site'
                  }
                  onClick={(e) => {
                    if (!isTrustedEvent(e)) return;
                    setPopoverOpen(false);
                    void onNeverOnThisSite();
                  }}
                >
                  Never on this site
                </button>
              ) : null}
              {target.fieldKey && target.versions.length > 0 ? (
                <button
                  type="button"
                  className="dv-inline-link"
                  onClick={(e) => {
                    if (!isTrustedEvent(e)) return;
                    setPopoverOpen(false);
                    onOpenTimeline(target.fieldKey!);
                  }}
                >
                  <HistoryIcon size={13} />
                  <span>Open timeline</span>
                </button>
              ) : null}
            </div>
          </div>
        </div>
      ) : null}
    </>
  );
}
