import { afterEach, describe, expect, it } from 'vitest';
import {
  collectTrackableElements,
  findMatchingElement,
  fingerprintElement,
  getCanonicalUrl,
  isLikelyDynamicId,
  resolveEditableRoot,
} from '@/core/fingerprint';
import type { FieldSnapshot } from '@/core/types';

function makeSnapshotFromFp(
  fp: ReturnType<typeof fingerprintElement>,
  value: string
): FieldSnapshot {
  return {
    id: 'snap-1',
    fieldKey: fp.fieldKey,
    canonicalUrl: fp.canonicalUrl,
    origin: fp.origin,
    kind: fp.kind,
    reason: 'autosave',
    charCount: value.length,
    wordCount: value.split(/\s+/).length,
    contentHash: 'hash',
    createdAt: Date.now(),
    fingerprintMeta: {
      tagName: fp.tagName,
      inputType: fp.inputType,
      inShadowDom: fp.inShadowDom,
      shadowHostTags: fp.shadowHostTags,
      fieldIndex: fp.fieldIndex,
      autocomplete: fp.autocomplete,
    },
    payload: {
      value,
      label: fp.label,
      placeholder: fp.placeholder,
      name: fp.name,
      pageTitle: 'Job Application',
      fullUrl: fp.canonicalUrl,
    },
  };
}

describe('fingerprint & Shadow DOM traversal', () => {
  afterEach(() => {
    document.body.innerHTML = '';
  });

  it('normalizes canonical URLs by stripping query params, hashes, and trailing slashes', () => {
    expect(getCanonicalUrl('https://jobs.lever.co/acme/apply/?utm_source=x#top')).toEqual({
      canonicalUrl: 'https://jobs.lever.co/acme/apply',
      origin: 'https://jobs.lever.co',
      pathname: '/acme/apply',
    });
  });

  it('detects dynamic framework IDs accurately', () => {
    expect(isLikelyDynamicId('input-4812')).toBe(true);
    expect(isLikelyDynamicId(':r1a:')).toBe(true);
    expect(isLikelyDynamicId('field-550e8400-e29b-41d4-a716-446655440000')).toBe(true);
    expect(isLikelyDynamicId('cover-letter')).toBe(false);
    expect(isLikelyDynamicId('email')).toBe(false);
  });

  it('produces identical fieldKeys across page reloads with regenerated dynamic IDs', () => {
    const url = 'https://workday.example.com/apply/role-1';

    document.body.innerHTML = `
      <form>
        <label for="input-4812">Why do you want to work here?</label>
        <textarea id="input-4812" placeholder="Write your response..."></textarea>
      </form>
    `;
    const firstTextarea = document.querySelector('textarea')!;
    const fp1 = fingerprintElement(firstTextarea, document, url);

    // Simulate reload where React/Workday regenerates the random ID
    document.body.innerHTML = `
      <form>
        <label for="input-9941">Why do you want to work here?</label>
        <textarea id="input-9941" placeholder="Write your response..."></textarea>
      </form>
    `;
    const secondTextarea = document.querySelector('textarea')!;
    const fp2 = fingerprintElement(secondTextarea, document, url);

    expect(fp1.fieldKey).toBe(fp2.fieldKey);
    expect(fp1.label).toBe('Why do you want to work here?');

    const snap = makeSnapshotFromFp(fp1, 'Because of the engineering culture.');
    expect(findMatchingElement(snap, document, url)).toBe(secondTextarea);
  });

  it('pierces nested Shadow DOM roots while ignoring DraftVault own UI', () => {
    const url = 'https://portal.example.com/checkout-notes';

    const outerHost = document.createElement('workday-form');
    const outerShadow = outerHost.attachShadow({ mode: 'open' });
    const innerHost = document.createElement('wd-field');
    const innerShadow = innerHost.attachShadow({ mode: 'open' });

    const label = document.createElement('label');
    label.setAttribute('for', 'input-7712');
    label.textContent = 'Portfolio URL';
    const shadowInput = document.createElement('input');
    shadowInput.type = 'url';
    shadowInput.id = 'input-7712';
    shadowInput.placeholder = 'https://github.com/you';
    innerShadow.append(label, shadowInput);
    outerShadow.appendChild(innerHost);

    // DraftVault's own overlay should never be collected
    const dvHost = document.createElement('div');
    dvHost.setAttribute('data-draftvault-ui', 'true');
    const dvShadow = dvHost.attachShadow({ mode: 'open' });
    const dvSearch = document.createElement('input');
    dvSearch.type = 'text';
    dvShadow.appendChild(dvSearch);

    document.body.append(outerHost, dvHost);

    const elements = collectTrackableElements(document);
    expect(elements).toEqual([shadowInput]);

    const fp = fingerprintElement(shadowInput, document, url, elements);
    expect(fp.inShadowDom).toBe(true);
    expect(fp.shadowHostTags).toEqual(['workday-form', 'wd-field']);
    expect(fp.label).toBe('Portfolio URL');

    const matched = findMatchingElement(makeSnapshotFromFp(fp, 'https://hashir.dev'), document, url);
    expect(matched).toBe(shadowInput);
  });

  it('resolves nested contenteditable child nodes to the outermost editable root', () => {
    const editor = document.createElement('div');
    editor.setAttribute('contenteditable', 'true');
    const paragraph = document.createElement('p');
    const span = document.createElement('span');
    span.textContent = 'Hello world';
    paragraph.appendChild(span);
    editor.appendChild(paragraph);
    document.body.appendChild(editor);

    expect(resolveEditableRoot(span)).toBe(editor);
    expect(collectTrackableElements(document)).toEqual([editor]);
  });
});
