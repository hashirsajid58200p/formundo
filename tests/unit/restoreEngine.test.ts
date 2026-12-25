import { afterEach, describe, expect, it, vi } from 'vitest';
import { fingerprintElement } from '@/core/fingerprint';
import {
  fillElementValue,
  findAutofillTargets,
  isElementVisibleForFill,
  restoreElementSnapshot,
  restoreFormSnapshots,
} from '@/core/restoreEngine';
import type { FieldSnapshot, ProfileFieldEntry } from '@/core/types';

function buildSnapshot(el: Element, url: string, value: string, htmlValue?: string): FieldSnapshot {
  const fp = fingerprintElement(el, document, url);
  return {
    id: `snap-${Math.random().toString(36).slice(2)}`,
    fieldKey: fp.fieldKey,
    canonicalUrl: fp.canonicalUrl,
    origin: fp.origin,
    kind: fp.kind,
    reason: 'autosave',
    charCount: value.length,
    wordCount: value.trim() ? value.trim().split(/\s+/).length : 0,
    contentHash: 'h',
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
      htmlValue,
      label: fp.label,
      placeholder: fp.placeholder,
      name: fp.name,
      pageTitle: 'Test Form',
      fullUrl: url,
    },
  };
}

describe('restoreEngine', () => {
  afterEach(() => {
    document.body.innerHTML = '';
  });

  it('restores React-style controlled inputs via native prototype setter, _valueTracker reset, and composed events', () => {
    const url = 'https://app.example.com/profile';
    const input = document.createElement('input');
    input.type = 'text';
    input.name = 'bio';
    document.body.appendChild(input);

    // Simulate React's value tracker + own instance property override
    const trackerSet = vi.fn();
    (input as unknown as { _valueTracker: { setValue: typeof trackerSet } })._valueTracker = {
      setValue: trackerSet,
    };

    const events: string[] = [];
    let observedValueOnInput = '';
    input.addEventListener('input', (ev) => {
      events.push(`input:${ev.bubbles}:${ev.composed}`);
      observedValueOnInput = input.value;
    });
    input.addEventListener('change', (ev) => {
      events.push(`change:${ev.bubbles}:${ev.composed}`);
    });

    const snap = buildSnapshot(input, url, 'Systems engineer building local-first tools');
    const res = restoreElementSnapshot(input, snap, undefined, { highlight: false });

    expect(res.restored).toBe(true);
    expect(res.method).toBe('native-setter');
    expect(input.value).toBe('Systems engineer building local-first tools');
    expect(observedValueOnInput).toBe('Systems engineer building local-first tools');
    expect(trackerSet).toHaveBeenCalledWith('');
    expect(events).toEqual(['input:true:true', 'change:true:true']);
  });

  it('restores rich-text contenteditable via synthetic ClipboardEvent("paste") when handled by editor AST', () => {
    const url = 'https://community.example.com/new-post';
    const editor = document.createElement('div');
    editor.setAttribute('contenteditable', 'true');
    editor.setAttribute('aria-label', 'Post Composer');
    document.body.appendChild(editor);

    // Simulate Lexical / ProseMirror custom paste handler
    let pastedPlain = '';
    let pastedHtml = '';
    editor.addEventListener('paste', (ev) => {
      const clip = ev as ClipboardEvent;
      pastedPlain = clip.clipboardData?.getData('text/plain') ?? '';
      pastedHtml = clip.clipboardData?.getData('text/html') ?? '';
      ev.preventDefault();
      editor.textContent = pastedPlain;
    });

    const snap = buildSnapshot(
      editor,
      url,
      'Rich post recovered cleanly',
      '<p><strong>Rich post</strong> recovered cleanly</p>'
    );

    const res = restoreElementSnapshot(editor, snap, undefined, { highlight: false });
    expect(res.restored).toBe(true);
    expect(res.method).toBe('clipboard-paste');
    expect(pastedPlain).toBe('Rich post recovered cleanly');
    expect(pastedHtml).toBe('<p><strong>Rich post</strong> recovered cleanly</p>');
    expect(editor.textContent).toBe('Rich post recovered cleanly');
  });

  it('falls back cleanly to execCommand / direct-text on plain contenteditable without a custom paste listener', () => {
    const url = 'https://notes.example.com/draft';
    const editor = document.createElement('div');
    editor.setAttribute('contenteditable', 'true');
    editor.setAttribute('aria-label', 'Quick Note');
    document.body.appendChild(editor);

    const inputSpy = vi.fn();
    editor.addEventListener('input', inputSpy);

    const snap = buildSnapshot(editor, url, 'Plain editable fallback text');
    const res = restoreElementSnapshot(editor, snap, undefined, { highlight: false });

    expect(res.restored).toBe(true);
    expect(['exec-command', 'direct-text']).toContain(res.method);
    expect(editor.textContent).toBe('Plain editable fallback text');
    expect(inputSpy).toHaveBeenCalled();
  });

  it('restores an entire multi-field form including Shadow DOM controls in 1 call', async () => {
    const url = 'https://jobs.example.com/apply';

    const nameInput = document.createElement('input');
    nameInput.type = 'text';
    nameInput.name = 'full_name';

    const letterArea = document.createElement('textarea');
    letterArea.name = 'cover_letter';

    const host = document.createElement('custom-role-picker');
    const shadow = host.attachShadow({ mode: 'open' });
    const shadowSelect = document.createElement('select');
    shadowSelect.name = 'role_level';
    const opt1 = document.createElement('option');
    opt1.value = 'mid';
    const opt2 = document.createElement('option');
    opt2.value = 'senior';
    shadowSelect.append(opt1, opt2);
    shadow.appendChild(shadowSelect);

    document.body.append(nameInput, letterArea, host);

    const snapshots = [
      buildSnapshot(nameInput, url, 'Hashir Sajid'),
      buildSnapshot(letterArea, url, 'Excited to build resilient browser engineering tools.'),
      buildSnapshot(shadowSelect, url, 'senior'),
    ];

    const result = await restoreFormSnapshots(snapshots, document, url, {
      highlight: false,
      batchWithRaf: false,
    });

    expect(result.restoredCount).toBe(3);
    expect(result.failedCount).toBe(0);
    expect(nameInput.value).toBe('Hashir Sajid');
    expect(letterArea.value).toBe('Excited to build resilient browser engineering tools.');
    expect(shadowSelect.value).toBe('senior');
  });

  it('refuses to restore into a sensitive password input', () => {
    const url = 'https://auth.example.com/login';
    const pwd = document.createElement('input');
    pwd.type = 'password';
    pwd.name = 'password';
    document.body.appendChild(pwd);

    const snap = buildSnapshot(pwd, url, 'never-restore-this');
    const res = restoreElementSnapshot(pwd, snap, undefined, { highlight: false });
    expect(res.restored).toBe(false);
    expect(res.method).toBe('skipped');
    expect(pwd.value).toBe('');
  });

  it('refuses to fill or autofill hidden, opacity-zero, aria-hidden, disabled, or pointer-events-none fields', () => {
    const visible = document.createElement('input');
    visible.type = 'email';
    visible.name = 'email';

    const displayNone = document.createElement('input');
    displayNone.type = 'email';
    displayNone.name = 'email';
    displayNone.style.display = 'none';

    const opacityZero = document.createElement('input');
    opacityZero.type = 'url';
    opacityZero.name = 'linkedin';
    opacityZero.style.opacity = '0';

    const ariaHiddenWrap = document.createElement('div');
    ariaHiddenWrap.setAttribute('aria-hidden', 'true');
    const ariaHiddenInput = document.createElement('input');
    ariaHiddenInput.type = 'url';
    ariaHiddenInput.name = 'github';
    ariaHiddenWrap.appendChild(ariaHiddenInput);

    const hiddenAttr = document.createElement('input');
    hiddenAttr.type = 'text';
    hiddenAttr.name = 'fullName';
    hiddenAttr.hidden = true;

    const pointerNone = document.createElement('input');
    pointerNone.type = 'url';
    pointerNone.name = 'website';
    pointerNone.style.pointerEvents = 'none';

    const readOnlyInput = document.createElement('input');
    readOnlyInput.type = 'email';
    readOnlyInput.name = 'email';
    readOnlyInput.readOnly = true;

    document.body.append(
      visible,
      displayNone,
      opacityZero,
      ariaHiddenWrap,
      hiddenAttr,
      pointerNone,
      readOnlyInput
    );

    expect(isElementVisibleForFill(visible)).toBe(true);
    expect(isElementVisibleForFill(displayNone)).toBe(false);
    expect(isElementVisibleForFill(opacityZero)).toBe(false);
    expect(isElementVisibleForFill(ariaHiddenInput)).toBe(false);
    expect(isElementVisibleForFill(hiddenAttr)).toBe(false);
    expect(isElementVisibleForFill(pointerNone)).toBe(false);
    expect(isElementVisibleForFill(readOnlyInput)).toBe(false);

    expect(fillElementValue(displayNone, 'a@b.com').filled).toBe(false);
    expect(displayNone.value).toBe('');
    expect(fillElementValue(opacityZero, 'https://linkedin.com/in/x').filled).toBe(false);
    expect(opacityZero.value).toBe('');

    const profile: ProfileFieldEntry[] = [
      {
        fieldKey: 'email',
        category: 'contact',
        isCustom: false,
        label: 'Email',
        tokens: ['email'],
        values: [{ value: 'jordan@acmelabs.io', updatedAt: Date.now(), useCount: 1 }],
        updatedAt: Date.now(),
      },
      {
        fieldKey: 'linkedin',
        category: 'links',
        isCustom: false,
        label: 'LinkedIn',
        tokens: ['linkedin'],
        values: [{ value: 'https://www.linkedin.com/in/jordantaylor', updatedAt: Date.now(), useCount: 1 }],
        updatedAt: Date.now(),
      },
      {
        fieldKey: 'github',
        category: 'links',
        isCustom: false,
        label: 'GitHub',
        tokens: ['github'],
        values: [{ value: 'https://github.com/jordantaylor', updatedAt: Date.now(), useCount: 1 }],
        updatedAt: Date.now(),
      },
    ];

    const targets = findAutofillTargets(profile, document);
    expect(targets.map((t) => t.element)).toEqual([visible]);
  });
});
