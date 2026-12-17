import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { FormTracker } from '@/capture/formTracker';
import { DEFAULT_VAULT_CONFIG } from '@/core/storage';
import type { SaveSnapshotInput } from '@/core/types';

describe('FormTracker', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    document.body.innerHTML = '';
  });

  afterEach(() => {
    vi.useRealTimers();
    document.body.innerHTML = '';
  });

  it('debounces typing and flushes pending drafts on pagehide', async () => {
    const saved: SaveSnapshotInput[] = [];
    const tracker = new FormTracker({
      config: { ...DEFAULT_VAULT_CONFIG, debounceMs: 1200 },
      onSave: (input) => {
        saved.push(input);
      },
    });
    tracker.start();

    const textarea = document.createElement('textarea');
    textarea.name = 'essay';
    document.body.appendChild(textarea);

    textarea.value = 'Drafting my systems architecture essay';
    textarea.dispatchEvent(new Event('input', { bubbles: true, composed: true }));

    // Not saved immediately before debounce
    expect(saved).toHaveLength(0);

    // Advance 1200ms -> autosave fires
    await vi.advanceTimersByTimeAsync(1200);
    expect(saved).toHaveLength(1);
    expect(saved[0]!.reason).toBe('autosave');
    expect(saved[0]!.value).toBe('Drafting my systems architecture essay');

    // Type more and fire pagehide BEFORE debounce expires
    textarea.value = 'Drafting my systems architecture essay with final conclusion';
    textarea.dispatchEvent(new Event('input', { bubbles: true, composed: true }));
    expect(saved).toHaveLength(1);

    window.dispatchEvent(new Event('pagehide'));
    await Promise.resolve();
    expect(saved).toHaveLength(2);
    expect(saved[1]!.reason).toBe('pagehide');
    expect(saved[1]!.value).toContain('final conclusion');

    tracker.destroy();
  });

  it('freezes an immediate pre-wipe snapshot when >35% of a >=80-char draft is deleted', () => {
    const saved: SaveSnapshotInput[] = [];
    const preWipes: SaveSnapshotInput[] = [];
    const tracker = new FormTracker({
      config: { ...DEFAULT_VAULT_CONFIG, debounceMs: 1200 },
      onSave: (input) => {
        saved.push(input);
      },
      onPreWipe: (input) => {
        preWipes.push(input);
      },
    });
    tracker.start();

    const textarea = document.createElement('textarea');
    textarea.name = 'proposal';
    document.body.appendChild(textarea);

    const longDraft =
      'This is a carefully written 120-character engineering proposal that took twenty minutes to compose cleanly without losing a word.';
    expect(longDraft.length).toBeGreaterThanOrEqual(80);

    textarea.value = longDraft;
    textarea.dispatchEvent(new Event('input', { bubbles: true, composed: true }));

    // Simulate accidental Ctrl+A -> Backspace before debounce even completes!
    textarea.value = '';
    textarea.dispatchEvent(new Event('input', { bubbles: true, composed: true }));

    expect(preWipes).toHaveLength(1);
    expect(saved).toHaveLength(1);
    expect(saved[0]!.reason).toBe('pre-wipe');
    expect(saved[0]!.value).toBe(longDraft);

    tracker.destroy();
  });

  it('flushes pending drafts on submit before the page can clear values', async () => {
    const saved: SaveSnapshotInput[] = [];
    const tracker = new FormTracker({
      config: { ...DEFAULT_VAULT_CONFIG, debounceMs: 1200 },
      onSave: (input) => {
        saved.push(input);
      },
    });
    tracker.start();

    const form = document.createElement('form');
    const textarea = document.createElement('textarea');
    textarea.name = 'why_here';
    const submit = document.createElement('button');
    submit.type = 'submit';
    form.append(textarea, submit);
    document.body.appendChild(form);

    textarea.value = 'Rapid draft before failed submit clears the form';
    textarea.dispatchEvent(new Event('input', { bubbles: true, composed: true }));
    expect(saved).toHaveLength(0);

    form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true, composed: true }));
    await Promise.resolve();
    expect(saved).toHaveLength(1);
    expect(saved[0]!.reason).toBe('manual');
    expect(saved[0]!.value).toContain('Rapid draft');

    tracker.destroy();
  });

  it('saves via max-wait even when debounce keeps resetting', async () => {
    const saved: SaveSnapshotInput[] = [];
    const tracker = new FormTracker({
      config: { ...DEFAULT_VAULT_CONFIG, debounceMs: 1200 },
      onSave: (input) => {
        saved.push(input);
      },
    });
    tracker.start();

    const textarea = document.createElement('textarea');
    textarea.name = 'essay';
    document.body.appendChild(textarea);

    textarea.value = 'word1';
    textarea.dispatchEvent(new Event('input', { bubbles: true, composed: true }));
    await vi.advanceTimersByTimeAsync(800);
    textarea.value = 'word1 word2';
    textarea.dispatchEvent(new Event('input', { bubbles: true, composed: true }));
    await vi.advanceTimersByTimeAsync(800);
    textarea.value = 'word1 word2 word3';
    textarea.dispatchEvent(new Event('input', { bubbles: true, composed: true }));

    // Debounce never completes (resets), but max-wait (~2s) should flush.
    await vi.advanceTimersByTimeAsync(500);
    expect(saved.length).toBeGreaterThanOrEqual(1);
    expect(saved[saved.length - 1]!.value).toContain('word3');

    tracker.destroy();
  });

  it('captures ARIA combobox option selection immediately', async () => {
    const saved: SaveSnapshotInput[] = [];
    const tracker = new FormTracker({
      config: { ...DEFAULT_VAULT_CONFIG, debounceMs: 1200 },
      onSave: (input) => {
        saved.push(input);
      },
    });
    tracker.start();

    const wrap = document.createElement('div');
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.setAttribute('role', 'combobox');
    btn.setAttribute('aria-controls', 'auth-list');
    btn.setAttribute('aria-label', 'Work Authorization');
    btn.textContent = 'Select work authorization…';
    const list = document.createElement('ul');
    list.id = 'auth-list';
    list.setAttribute('role', 'listbox');
    const opt = document.createElement('li');
    opt.setAttribute('role', 'option');
    opt.setAttribute('data-value', 'Require Sponsorship');
    opt.textContent = 'Require Sponsorship';
    list.appendChild(opt);
    wrap.append(btn, list);
    document.body.appendChild(wrap);

    opt.addEventListener('click', () => {
      btn.textContent = 'Require Sponsorship';
    });
    opt.click();
    await Promise.resolve();
    await Promise.resolve();

    expect(saved).toHaveLength(1);
    expect(saved[0]!.value).toBe('Require Sponsorship');

    tracker.destroy();
  });

  it('captures inputs inside Shadow DOM and never captures password fields', async () => {
    const saved: SaveSnapshotInput[] = [];
    const tracker = new FormTracker({
      config: { ...DEFAULT_VAULT_CONFIG, debounceMs: 500 },
      onSave: (input) => {
        saved.push(input);
      },
    });
    tracker.start();

    const host = document.createElement('shadow-form');
    const shadow = host.attachShadow({ mode: 'open' });
    const shadowInput = document.createElement('input');
    shadowInput.type = 'text';
    shadowInput.name = 'applicant_name';

    const passwordInput = document.createElement('input');
    passwordInput.type = 'password';
    passwordInput.name = 'account_password';

    shadow.append(shadowInput, passwordInput);
    document.body.appendChild(host);

    shadowInput.value = 'Ada Lovelace';
    shadowInput.dispatchEvent(new Event('input', { bubbles: true, composed: true }));

    passwordInput.value = 'SuperSecret123!';
    passwordInput.dispatchEvent(new Event('input', { bubbles: true, composed: true }));

    await vi.advanceTimersByTimeAsync(500);

    expect(saved).toHaveLength(1);
    expect(saved[0]!.value).toBe('Ada Lovelace');
    expect(saved[0]!.fingerprint.inShadowDom).toBe(true);

    tracker.destroy();
  });
});
