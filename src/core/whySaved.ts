import { extractLabelText } from './fingerprint';
import { isKnownApplicationPlatform } from './siteLists';
import type { SnapshotReason } from './types';

function hostFromUrl(url?: string): string {
  if (!url) return '';
  try {
    return new URL(url).hostname;
  } catch {
    return url.replace(/^https?:\/\//, '').split('/')[0] ?? '';
  }
}

export function buildDraftSavedReason(
  element: Element,
  url: string,
  alwaysAllowed: boolean
): string {
  const host = hostFromUrl(url);
  const label = extractLabelText(element).slice(0, 48);
  const site = host || 'this site';
  if (alwaysAllowed) {
    return `Long answer on ${site} (Always help on this site enabled)`;
  }
  if (isKnownApplicationPlatform(url)) {
    return label
      ? `Long application answer on ${site} ("${label}")`
      : `Long application answer on ${site}`;
  }
  return label
    ? `Application question on ${site} ("${label}")`
    : `Long answer on ${site}`;
}

export function buildProfileSavedReason(
  element: Element,
  fieldLabel: string,
  url: string,
  manualRightClick = false
): string {
  const host = hostFromUrl(url) || 'this site';
  if (manualRightClick) {
    return `Saved by you via right-click on ${host}`;
  }
  const ac = (element.getAttribute('autocomplete') || '').trim();
  if (ac) {
    return `Matched ${fieldLabel} field (autocomplete="${ac}") on ${host}`;
  }
  return `Matched ${fieldLabel} field on ${host}`;
}

export function describeWhyDraftSaved(snap: {
  reason?: SnapshotReason;
  origin?: string;
  payload: { label?: string; name?: string; savedReason?: string };
}): string {
  if (snap.payload.savedReason?.trim()) {
    return snap.payload.savedReason.trim();
  }
  const host = hostFromUrl(snap.origin) || 'this page';
  const field = snap.payload.label || snap.payload.name;
  if (snap.reason === 'pre-wipe') {
    return `Backed up before text was cleared on ${host}`;
  }
  return field
    ? `Long application answer saved on ${host} ("${field.slice(0, 48)}")`
    : `Long application answer saved on ${host}`;
}

export function describeWhyProfileSaved(item: {
  fieldKey: string;
  label?: string;
  isCustom?: boolean;
  savedReason?: string;
  sourceOrigin?: string;
}): string {
  if (item.savedReason?.trim()) {
    return item.savedReason.trim();
  }
  const host = hostFromUrl(item.sourceOrigin);
  const label = item.label || item.fieldKey;
  if (item.isCustom) {
    return host
      ? `Saved custom field "${label}" from ${host}`
      : `Saved custom field "${label}" by you`;
  }
  return host ? `Matched ${label} field on ${host}` : `Saved ${label} in your profile`;
}
