import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { FormTracker } from '@/capture/formTracker';
import { evaluateCaptureGate, evaluateSiteGate } from '@/core/captureGate';
import { isKnownApplicationPlatform, matchDefaultOffSite } from '@/core/siteLists';
import { DEFAULT_VAULT_CONFIG } from '@/core/storage';
import type { SaveSnapshotInput, VaultConfig } from '@/core/types';

const CONSENTED_CONFIG: VaultConfig = {
  ...structuredClone(DEFAULT_VAULT_CONFIG),
  dataConsentAccepted: true,
};

function withAllowedDomain(domain: string): VaultConfig {
  return {
    ...structuredClone(CONSENTED_CONFIG),
    exclusions: {
      ...structuredClone(CONSENTED_CONFIG.exclusions),
      allowedDomains: [domain],
    },
  };
}

describe('Smart Capture Phase C: Gates 1 to 4', () => {
  beforeEach(() => {
    document.title = 'Test Page';
    document.body.innerHTML = '';
  });

  afterEach(() => {
    vi.useRealTimers();
    document.body.innerHTML = '';
  });

  it('Gate 1: blocks AI chats, search engines, webmail, messaging, banking, and code editors by default', () => {
    expect(matchDefaultOffSite('https://chatgpt.com/c/123')?.category).toBe('ai-chat');
    expect(matchDefaultOffSite('https://claude.ai/chat/abc')?.category).toBe('ai-chat');
    expect(matchDefaultOffSite('https://www.google.com/search?q=test')?.category).toBe('search');
    expect(matchDefaultOffSite('https://mail.google.com/mail/u/0/#inbox')?.category).toBe('webmail');
    expect(matchDefaultOffSite('https://web.whatsapp.com/')?.category).toBe('messaging');
    expect(matchDefaultOffSite('https://discord.com/channels/1/2')?.category).toBe('messaging');
    expect(matchDefaultOffSite('https://ebanking.meezanbank.com/transfer')?.category).toBe('banking');
    expect(matchDefaultOffSite('https://vscode.dev/')?.category).toBe('code-editor');

    // Non-messaging Slack marketing/contact form is NOT default-off
    expect(matchDefaultOffSite('https://slack.com/contact-sales')).toBeNull();
    expect(isKnownApplicationPlatform('https://job-boards.greenhouse.io/acme/jobs/1')).toBe(true);
    expect(isKnownApplicationPlatform('https://ugadmissions.nust.edu.pk/apply')).toBe(true);
  });

  it('Gate 1 + Gate 3: "Always help on this site" overrides default-off site list but NEVER overrides Gate 3 secrets/OTP/CNIC/checkout', () => {
    const allowedChatCfg = withAllowedDomain('chatgpt.com');
    expect(evaluateSiteGate('https://chatgpt.com/c/1', allowedChatCfg).allowed).toBe(true);

    // Even if user added a domain to allowedDomains, Gate 3 still blocks passwords, OTPs, CC, CNIC, and sensitive URLs
    const allowedBankCfg = withAllowedDomain('checkout.stripe.com');
    const stripeGate = evaluateSiteGate('https://checkout.stripe.com/c/pay/test', allowedBankCfg);
    expect(stripeGate.allowed).toBe(false);
    expect(stripeGate.gate).toBe(3);

    document.body.innerHTML = `
      <form>
        <label for="otp">Enter verification code</label>
        <input id="otp" autocomplete="one-time-code" />
        <label for="cnic">CNIC Number</label>
        <input id="cnic" name="cnic" />
        <label for="cc">Card</label>
        <input id="cc" autocomplete="cc-number" />
      </form>
    `;
    const allowedExample = withAllowedDomain('app.example.com');
    const otpDecision = evaluateCaptureGate({
      element: document.getElementById('otp')!,
      url: 'https://app.example.com/form',
      value: '482913',
      config: allowedExample,
      intent: 'profile',
    });
    expect(otpDecision.allowed).toBe(false);
    expect(otpDecision.gate).toBe(3);
    expect(otpDecision.reason).toBe('reject-gate3-otp');

    const cnicDecision = evaluateCaptureGate({
      element: document.getElementById('cnic')!,
      url: 'https://app.example.com/form',
      value: '35202-0000000-1',
      config: allowedExample,
      intent: 'profile',
    });
    expect(cnicDecision.allowed).toBe(false);
    expect(cnicDecision.gate).toBe(3);
    expect(cnicDecision.reason).toBe('reject-gate3-national-id');

    const ccDecision = evaluateCaptureGate({
      element: document.getElementById('cc')!,
      url: 'https://app.example.com/form',
      value: '4000 0000 0000 0002',
      config: allowedExample,
      intent: 'profile',
    });
    expect(ccDecision.allowed).toBe(false);
    expect(ccDecision.gate).toBe(3);
    expect(ccDecision.reason).toBe('reject-gate3-payment');
  });

  it('Gate 2: rejects search boxes, comboboxes, editor widgets, outside-form contenteditable, and lone chat box + Send button', () => {
    document.body.innerHTML = `
      <main>
        <input id="s1" type="search" />
        <input id="s2" role="searchbox" />
        <input id="s3" role="combobox" />
        <div id="pm" class="ProseMirror" contenteditable="true"></div>
        <div id="ce-out" contenteditable="true"></div>
        <div class="chat-wrap">
          <textarea id="chat-lone" placeholder="Ask AI anything"></textarea>
          <button type="button">Send</button>
        </div>
      </main>
    `;
    const url = 'https://docs.example.com/guide';
    const longText = 'This is a long question exceeding thirty characters typed in a widget.';

    for (const id of ['s1', 's2', 's3', 'pm', 'ce-out', 'chat-lone']) {
      const dec = evaluateCaptureGate({
        element: document.getElementById(id)!,
        url,
        value: longText,
        config: CONSENTED_CONFIG,
        intent: 'draft',
      });
      expect(dec.allowed, `expected Gate 2 reject for #${id}`).toBe(false);
      expect(dec.gate, `expected gate=2 for #${id}`).toBe(2);
    }
  });

  it('Gate 2 dynamic heuristic: stops capturing a lone box that empties immediately after pressing Enter', async () => {
    vi.useFakeTimers();
    const saved: SaveSnapshotInput[] = [];
    const tracker = new FormTracker({
      config: { ...withAllowedDomain('localhost'), debounceMs: 500 },
      onSave: (input) => {
        saved.push(input);
      },
    });
    tracker.start();

    document.body.innerHTML = `
      <div class="composer">
        <textarea id="chat" name="prompt_input"></textarea>
        <button type="button">Send</button>
      </div>
    `;
    const box = document.getElementById('chat') as HTMLTextAreaElement;
    box.value = 'Hello world, this is a forty-character chat message sent on Enter.';
    box.dispatchEvent(new Event('input', { bubbles: true }));

    // User presses Enter and the chat app clears the input immediately
    box.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    box.value = '';
    box.dispatchEvent(new Event('input', { bubbles: true }));
    await vi.advanceTimersByTimeAsync(700);

    expect(saved).toHaveLength(0);
    expect(tracker.enterClearedElements.has(box)).toBe(true);

    // Even if user types another long message later, this element is permanently marked as an Enter-cleared composer
    box.value = 'Second long chat message after Enter-cleared detection already tripped.';
    box.dispatchEvent(new Event('input', { bubbles: true }));
    await vi.advanceTimersByTimeAsync(700);
    expect(saved).toHaveLength(0);

    tracker.destroy();
  });

  it('Gate 3 whole verification step: rejects even unmarked inputs on a dedicated verification step', () => {
    document.title = 'Step 2: Identity Verification';
    document.body.innerHTML = `
      <main>
        <h2>Verify your email to continue</h2>
        <p>Please enter the code sent to your inbox below.</p>
        <form>
          <input id="unmarked" name="value" />
          <button type="submit">Continue</button>
        </form>
      </main>
    `;
    const dec = evaluateCaptureGate({
      element: document.getElementById('unmarked')!,
      url: 'https://account.service.example/step-2',
      value: '402819',
      config: CONSENTED_CONFIG,
      intent: 'profile',
    });
    expect(dec.allowed).toBe(false);
    expect(dec.gate).toBe(3);
    expect(dec.reason).toBe('reject-gate3-verification-step');
  });

  it('Gate 4 + Long answers: requires >=30 chars and application question / app platform / Always-help, rejecting short or non-application textareas', () => {
    document.body.innerHTML = `
      <form>
        <label for="why">Why do you want to join our engineering team?</label>
        <textarea id="why"></textarea>
        <label for="diet">Dietary instructions</label>
        <textarea id="diet"></textarea>
        <label for="name">Full Name</label>
        <input id="name" autocomplete="name" />
        <label for="email">Email</label>
        <input id="email" type="email" autocomplete="email" />
      </form>
    `;
    const url = 'https://company.example/careers-form';
    const longAnswer =
      'I have built browser extensions and distributed TypeScript apps for five years.';

    // Qualifying long application answer passes draft gate
    expect(
      evaluateCaptureGate({
        element: document.getElementById('why')!,
        url,
        value: longAnswer,
        config: CONSENTED_CONFIG,
        intent: 'draft',
      })
    ).toMatchObject({ allowed: true, reason: 'allow-draft' });

    // Short (<30 chars) application answer rejected
    expect(
      evaluateCaptureGate({
        element: document.getElementById('why')!,
        url,
        value: 'Sounds great!',
        config: CONSENTED_CONFIG,
        intent: 'draft',
      })
    ).toMatchObject({ allowed: false, reason: 'reject-draft-too-short' });

    // Non-application textarea rejected on generic site
    expect(
      evaluateCaptureGate({
        element: document.getElementById('diet')!,
        url,
        value: longAnswer,
        config: CONSENTED_CONFIG,
        intent: 'draft',
      })
    ).toMatchObject({ allowed: false, reason: 'reject-draft-not-application-question' });

    // Single-line <input> is NOT saved as a draft (profile only!)
    expect(
      evaluateCaptureGate({
        element: document.getElementById('email')!,
        url,
        value: 'maya.lin@example.com',
        config: CONSENTED_CONFIG,
        intent: 'draft',
      })
    ).toMatchObject({ allowed: false, reason: 'reject-draft-not-long-answer-control' });
    expect(
      evaluateCaptureGate({
        element: document.getElementById('email')!,
        url,
        value: 'maya.lin@example.com',
        config: CONSENTED_CONFIG,
        intent: 'profile',
      })
    ).toMatchObject({ allowed: true, reason: 'allow-profile' });
  });
});
