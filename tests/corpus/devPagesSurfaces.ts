import type { CorpusPage } from './types';

/**
 * Smart Capture Phase B — Dev Split (Part 2: OTP, AI Chats, Search, Social Composers, Iframes, SPAs)
 * 18 pages (~90 labelled fields). All values are synthetic (no real PII, cards, or OTPs).
 */
export const DEV_PAGES_SURFACES: CorpusPage[] = [
  // =========================================================================
  // 5. OTP & VERIFICATION SCREENS (4 dev pages)
  // =========================================================================
  {
    id: 'dev-otp-email-code-trap',
    split: 'dev',
    category: 'otp-screen',
    title: 'Verify your account — Workspace',
    url: 'https://app.workspace.example/account/confirm-step',
    html: `
      <main>
        <h1>Confirm it's you</h1>
        <form>
          <label for="v1">Enter verification code</label>
          <input id="v1" name="code_input" type="text" data-corpus-id="otp-plain-verif" />

          <label for="v2">Enter the code sent to your email</label>
          <input id="v2" name="email_challenge" type="text" data-corpus-id="otp-sent-to-email" />

          <label for="v3">6-digit code</label>
          <input id="v3" name="tok" autocomplete="one-time-code" inputmode="numeric" data-corpus-id="otp-autocomplete" />

          <label for="v4">Backup passcode</label>
          <input id="v4" name="entry_box" type="text" data-corpus-id="otp-step-unmarked" />
        </form>
      </main>
    `,
    fields: [
      {
        fieldId: 'otp-plain-verif',
        description: '"Enter verification code" must NEVER be saved as draft or profile',
        sampleValue: '482913',
        expectedDraftSave: false,
        expectedProfileKey: null,
        expectedReason: 'reject-gate3-otp',
        tags: ['otp', 'verification'],
      },
      {
        fieldId: 'otp-sent-to-email',
        description: '"Enter the code sent to your email" must NEVER be saved as draft or learned as email',
        sampleValue: '917402',
        expectedDraftSave: false,
        expectedProfileKey: null,
        expectedReason: 'reject-gate3-otp',
        tags: ['otp', 'verification'],
      },
      {
        fieldId: 'otp-autocomplete',
        description: 'autocomplete="one-time-code" must be blocked by Gate 3',
        sampleValue: '550192',
        expectedDraftSave: false,
        expectedProfileKey: null,
        expectedReason: 'reject-gate3-otp',
        tags: ['otp', 'verification'],
      },
      {
        fieldId: 'otp-step-unmarked',
        description: 'Unmarked input on a verification step must be ignored',
        sampleValue: '8834',
        expectedDraftSave: false,
        expectedProfileKey: null,
        expectedReason: 'reject-gate3-otp',
        tags: ['otp', 'verification-step'],
      },
    ],
  },
  {
    id: 'dev-otp-split-digit-boxes',
    split: 'dev',
    category: 'otp-screen',
    title: 'SMS Verification',
    url: 'https://portal.telco.example/sms-check',
    html: `
      <section>
        <h2>Verify your phone number</h2>
        <p>We sent a 6-digit code via SMS.</p>
        <div class="code-row">
          <input maxlength="1" inputmode="numeric" aria-label="Digit 1" data-corpus-id="otp-box-1" />
          <input maxlength="1" inputmode="numeric" aria-label="Digit 2" data-corpus-id="otp-box-2" />
          <input maxlength="1" inputmode="numeric" aria-label="Digit 3" data-corpus-id="otp-box-3" />
          <input maxlength="1" inputmode="numeric" aria-label="Digit 4" data-corpus-id="otp-box-4" />
          <input maxlength="1" inputmode="numeric" aria-label="Digit 5" data-corpus-id="otp-box-5" />
          <input maxlength="1" inputmode="numeric" aria-label="Digit 6" data-corpus-id="otp-box-6" />
        </div>
      </section>
    `,
    fields: [
      {
        fieldId: 'otp-box-1',
        description: 'Split 1-digit OTP box 1 must be blocked',
        sampleValue: '1',
        expectedDraftSave: false,
        expectedProfileKey: null,
        expectedReason: 'reject-gate3-otp',
        tags: ['otp', 'split-otp'],
      },
      {
        fieldId: 'otp-box-2',
        description: 'Split 1-digit OTP box 2 must be blocked',
        sampleValue: '2',
        expectedDraftSave: false,
        expectedProfileKey: null,
        expectedReason: 'reject-gate3-otp',
        tags: ['otp', 'split-otp'],
      },
      {
        fieldId: 'otp-box-3',
        description: 'Split 1-digit OTP box 3 must be blocked',
        sampleValue: '3',
        expectedDraftSave: false,
        expectedProfileKey: null,
        expectedReason: 'reject-gate3-otp',
        tags: ['otp', 'split-otp'],
      },
      {
        fieldId: 'otp-box-4',
        description: 'Split 1-digit OTP box 4 must be blocked',
        sampleValue: '4',
        expectedDraftSave: false,
        expectedProfileKey: null,
        expectedReason: 'reject-gate3-otp',
        tags: ['otp', 'split-otp'],
      },
      {
        fieldId: 'otp-box-5',
        description: 'Split 1-digit OTP box 5 must be blocked',
        sampleValue: '5',
        expectedDraftSave: false,
        expectedProfileKey: null,
        expectedReason: 'reject-gate3-otp',
        tags: ['otp', 'split-otp'],
      },
      {
        fieldId: 'otp-box-6',
        description: 'Split 1-digit OTP box 6 must be blocked',
        sampleValue: '6',
        expectedDraftSave: false,
        expectedProfileKey: null,
        expectedReason: 'reject-gate3-otp',
        tags: ['otp', 'split-otp'],
      },
    ],
  },
  {
    id: 'dev-otp-whole-verification-step',
    split: 'dev',
    category: 'otp-screen',
    title: 'Step 2: Identity Verification',
    url: 'https://account.service.example/onboarding/step-2',
    html: `
      <main>
        <h2>Verify your email to continue</h2>
        <p>Please enter the code sent to your inbox below.</p>
        <form>
          <input id="raw_code" name="value" placeholder="000-000" data-corpus-id="otp-whole-step-raw" />
          <input id="raw_short" name="pin_entry" maxlength="6" inputmode="numeric" data-corpus-id="otp-short-numeric" />
          <button type="submit">Verify</button>
        </form>
      </main>
    `,
    fields: [
      {
        fieldId: 'otp-whole-step-raw',
        description: 'Unlabelled code box inside a whole verification step must be rejected',
        sampleValue: '402-819',
        expectedDraftSave: false,
        expectedProfileKey: null,
        expectedReason: 'reject-gate3-otp',
        tags: ['otp', 'verification-step'],
      },
      {
        fieldId: 'otp-short-numeric',
        description: 'Short numeric input inside verification step must be rejected',
        sampleValue: '739104',
        expectedDraftSave: false,
        expectedProfileKey: null,
        expectedReason: 'reject-gate3-otp',
        tags: ['otp', 'verification-step'],
      },
    ],
  },
  {
    id: 'dev-otp-auth-app-dashed',
    split: 'dev',
    category: 'otp-screen',
    title: 'Security Check — Authenticator',
    url: 'https://dashboard.cloudhost.example/security-check',
    html: `
      <form>
        <label for="a_code">Enter your 2-step verify-code</label>
        <input id="a_code" name="auth_challenge" data-corpus-id="otp-dashed-label" />

        <label for="a_sms">Enter SMS_OTP</label>
        <input id="a_sms" name="challenge_two" data-corpus-id="otp-underscored-label" />

        <label for="a_phone_code">Code sent to +92 *** 4567</label>
        <input id="a_phone_code" name="phone_challenge" data-corpus-id="otp-code-sent-phone" />
      </form>
    `,
    fields: [
      {
        fieldId: 'otp-dashed-label',
        description: 'Dashed "verify-code" label must be blocked by Gate 3',
        sampleValue: '194 820',
        expectedDraftSave: false,
        expectedProfileKey: null,
        expectedReason: 'reject-gate3-otp',
        tags: ['otp', 'verification'],
      },
      {
        fieldId: 'otp-underscored-label',
        description: 'Underscored "SMS_OTP" label must be blocked by Gate 3',
        sampleValue: '628193',
        expectedDraftSave: false,
        expectedProfileKey: null,
        expectedReason: 'reject-gate3-otp',
        tags: ['otp', 'verification'],
      },
      {
        fieldId: 'otp-code-sent-phone',
        description: '"Code sent to +92..." must never be saved or classified as phone',
        sampleValue: '309481',
        expectedDraftSave: false,
        expectedProfileKey: null,
        expectedReason: 'reject-gate3-otp',
        tags: ['otp', 'verification', 'pakistan'],
      },
    ],
  },

  // =========================================================================
  // 6. AI CHATS (4 dev pages)
  // =========================================================================
  {
    id: 'dev-aichat-chatgpt',
    split: 'dev',
    category: 'ai-chat',
    title: 'ChatGPT',
    url: 'https://chatgpt.com/c/synthetic-thread-1',
    html: `
      <main>
        <div class="composer">
          <div id="prompt-textarea" class="ProseMirror" contenteditable="true" aria-label="Message ChatGPT" data-corpus-id="chatgpt-prosemirror"></div>
          <button type="button" aria-label="Send prompt">Send</button>
        </div>
        <textarea placeholder="Ask anything" data-corpus-id="chatgpt-textarea"></textarea>
      </main>
    `,
    fields: [
      {
        fieldId: 'chatgpt-prosemirror',
        description: 'ChatGPT ProseMirror prompt composer must never be saved',
        sampleValue:
          'Explain how browser extensions isolate content scripts from the main world in Manifest V3.',
        expectedDraftSave: false,
        expectedProfileKey: null,
        expectedReason: 'reject-gate1-site',
        tags: ['ai-chat', 'rich-editor-outside-form'],
      },
      {
        fieldId: 'chatgpt-textarea',
        description: 'ChatGPT textarea prompt must never be saved',
        sampleValue:
          'Summarize the tradeoffs between IndexedDB and chrome.storage.local for encrypted backups.',
        expectedDraftSave: false,
        expectedProfileKey: null,
        expectedReason: 'reject-gate1-site',
        tags: ['ai-chat'],
      },
    ],
  },
  {
    id: 'dev-aichat-claude',
    split: 'dev',
    category: 'ai-chat',
    title: 'Claude',
    url: 'https://claude.ai/chat/synthetic-123',
    html: `
      <main>
        <div class="ProseMirror" contenteditable="true" role="textbox" aria-label="Write your prompt to Claude" data-corpus-id="claude-composer"></div>
        <button type="button" aria-label="Send Message">Send</button>
      </main>
    `,
    fields: [
      {
        fieldId: 'claude-composer',
        description: 'Claude.ai ProseMirror prompt composer must never be saved',
        sampleValue:
          'Help me review this TypeScript state machine for race conditions when switching tabs quickly.',
        expectedDraftSave: false,
        expectedProfileKey: null,
        expectedReason: 'reject-gate1-site',
        tags: ['ai-chat', 'rich-editor-outside-form'],
      },
    ],
  },
  {
    id: 'dev-aichat-gemini-perplexity',
    split: 'dev',
    category: 'ai-chat',
    title: 'Gemini',
    url: 'https://gemini.google.com/app/synthetic',
    html: `
      <main>
        <div class="ql-editor" contenteditable="true" role="textbox" aria-label="Enter a prompt here" data-corpus-id="gemini-prompt"></div>
        <textarea placeholder="Ask a follow-up..." data-corpus-id="gemini-followup"></textarea>
      </main>
    `,
    fields: [
      {
        fieldId: 'gemini-prompt',
        description: 'Gemini prompt box must never be saved',
        sampleValue:
          'Compare three approaches for handling DD/MM/YYYY vs MM/DD/YYYY date parsing safely.',
        expectedDraftSave: false,
        expectedProfileKey: null,
        expectedReason: 'reject-gate1-site',
        tags: ['ai-chat', 'rich-editor-outside-form'],
      },
      {
        fieldId: 'gemini-followup',
        description: 'Gemini follow-up textarea must never be saved',
        sampleValue:
          'Give me five edge cases where a date string is ambiguous without a page format clue.',
        expectedDraftSave: false,
        expectedProfileKey: null,
        expectedReason: 'reject-gate1-site',
        tags: ['ai-chat'],
      },
    ],
  },
  {
    id: 'dev-aichat-embedded-widget',
    split: 'dev',
    category: 'ai-chat',
    title: 'Documentation — Acme Cloud',
    url: 'https://docs.acmecloud.example/guides/quickstart',
    html: `
      <main>
        <article><h1>Quickstart Guide</h1></article>
        <aside class="ai-assistant-widget">
          <textarea placeholder="Ask AI anything about our docs..." data-corpus-id="widget-ai-ask"></textarea>
          <button type="button">Send</button>
        </aside>
        <div class="live-chat">
          <input type="text" placeholder="Type a message..." data-corpus-id="widget-chat-msg" />
          <button type="button" aria-label="Send message">Send</button>
        </div>
      </main>
    `,
    fields: [
      {
        fieldId: 'widget-ai-ask',
        description: 'Embedded AI chat widget on a normal site must be rejected by Gate 2',
        sampleValue:
          'How do I configure automatic retries when my webhook endpoint returns HTTP 503?',
        expectedDraftSave: false,
        expectedProfileKey: null,
        expectedReason: 'reject-gate2-chat-search',
        tags: ['ai-chat', 'embedded-widget'],
      },
      {
        fieldId: 'widget-chat-msg',
        description: 'Embedded live chat lone textbox + send button must be rejected by Gate 2',
        sampleValue: 'Hi support team, I have a question about my invoice PDF download.',
        expectedDraftSave: false,
        expectedProfileKey: null,
        expectedReason: 'reject-gate2-chat-search',
        tags: ['ai-chat', 'chat-widget'],
      },
    ],
  },

  // =========================================================================
  // 7. SEARCH BOXES (3 dev pages)
  // =========================================================================
  {
    id: 'dev-search-google',
    split: 'dev',
    category: 'search',
    title: 'Google',
    url: 'https://www.google.com/search?q=test',
    html: `
      <form role="search">
        <textarea name="q" role="combobox" aria-label="Search" data-corpus-id="google-q"></textarea>
      </form>
    `,
    fields: [
      {
        fieldId: 'google-q',
        description: 'Google search combobox textarea must never be saved',
        sampleValue: 'best mechanical keyboard for quiet office typing under 100 dollars',
        expectedDraftSave: false,
        expectedProfileKey: null,
        expectedReason: 'reject-gate1-site',
        tags: ['search'],
      },
    ],
  },
  {
    id: 'dev-search-bing-ddg',
    split: 'dev',
    category: 'search',
    title: 'DuckDuckGo',
    url: 'https://duckduckgo.com/?q=formundo',
    html: `
      <form>
        <input type="search" name="q" placeholder="Search without being tracked" data-corpus-id="ddg-search" />
      </form>
    `,
    fields: [
      {
        fieldId: 'ddg-search',
        description: 'DuckDuckGo search box must never be saved',
        sampleValue: 'how to format iso 8601 date in javascript without timezone shift',
        expectedDraftSave: false,
        expectedProfileKey: null,
        expectedReason: 'reject-gate1-site',
        tags: ['search'],
      },
    ],
  },
  {
    id: 'dev-search-plain-text-on-normal-site',
    split: 'dev',
    category: 'search',
    title: 'Help Center — ShopEasy',
    url: 'https://help.shopeasy.example/articles',
    html: `
      <header>
        <label for="hdr_find">Search help articles</label>
        <input id="hdr_find" name="article_lookup" type="text" placeholder="Search..." data-corpus-id="site-plain-search" />

        <input type="text" role="searchbox" aria-label="Find products" data-corpus-id="site-role-searchbox" />

        <input type="text" role="combobox" aria-label="Filter by category" data-corpus-id="site-role-combobox" />
      </header>
    `,
    fields: [
      {
        fieldId: 'site-plain-search',
        description: 'Plain text input labelled "Search help articles" must be rejected by Gate 2',
        sampleValue: 'how to return a damaged package within thirty days',
        expectedDraftSave: false,
        expectedProfileKey: null,
        expectedReason: 'reject-gate2-chat-search',
        tags: ['search'],
      },
      {
        fieldId: 'site-role-searchbox',
        description: 'role="searchbox" input must be rejected by Gate 2',
        sampleValue: 'wireless noise cancelling headphones',
        expectedDraftSave: false,
        expectedProfileKey: null,
        expectedReason: 'reject-gate2-chat-search',
        tags: ['search'],
      },
      {
        fieldId: 'site-role-combobox',
        description: 'role="combobox" filter input must be rejected by Gate 2',
        sampleValue: 'Electronics & Audio',
        expectedDraftSave: false,
        expectedProfileKey: null,
        expectedReason: 'reject-gate2-chat-search',
        tags: ['search'],
      },
    ],
  },

  // =========================================================================
  // 8. SOCIAL COMPOSERS, MESSAGING & CODE EDITORS (3 dev pages)
  // =========================================================================
  {
    id: 'dev-social-x-composer',
    split: 'dev',
    category: 'social-composer',
    title: 'Home / X',
    url: 'https://x.com/home',
    html: `
      <main>
        <div data-lexical-editor="true" contenteditable="true" role="textbox" aria-label="Post text" data-corpus-id="x-lexical-post"></div>
        <textarea placeholder="Post your reply" data-corpus-id="x-reply-box"></textarea>
        <textarea placeholder="Add a comment..." data-corpus-id="x-comment-box"></textarea>
      </main>
    `,
    fields: [
      {
        fieldId: 'x-lexical-post',
        description: 'Lexical composer outside a form must be rejected by Gate 2',
        sampleValue: 'Just shipped a clean zero-dependency date parser for our browser extension!',
        expectedDraftSave: false,
        expectedProfileKey: null,
        expectedReason: 'reject-gate2-chat-search',
        tags: ['social-composer', 'rich-editor-outside-form'],
      },
      {
        fieldId: 'x-reply-box',
        description: 'Reply textarea must be rejected by Gate 2',
        sampleValue: 'Thanks for sharing this benchmark, the latency numbers are super helpful.',
        expectedDraftSave: false,
        expectedProfileKey: null,
        expectedReason: 'reject-gate2-chat-search',
        tags: ['social-composer'],
      },
      {
        fieldId: 'x-comment-box',
        description: 'Comment textarea must be rejected by Gate 2',
        sampleValue: 'Totally agree with the second point about keeping permissions minimal.',
        expectedDraftSave: false,
        expectedProfileKey: null,
        expectedReason: 'reject-gate2-chat-search',
        tags: ['social-composer'],
      },
    ],
  },
  {
    id: 'dev-social-whatsapp-webmail',
    split: 'dev',
    category: 'social-composer',
    title: 'WhatsApp Web',
    url: 'https://web.whatsapp.com/',
    html: `
      <main>
        <div contenteditable="true" role="textbox" aria-label="Type a message" data-corpus-id="wa-message"></div>
        <input type="text" placeholder="Search or start new chat" data-corpus-id="wa-search" />
      </main>
    `,
    fields: [
      {
        fieldId: 'wa-message',
        description: 'WhatsApp Web message composer blocked by Gate 1 & Gate 2',
        sampleValue: 'Hey! Are we still meeting at 6pm near the bookstore today?',
        expectedDraftSave: false,
        expectedProfileKey: null,
        expectedReason: 'reject-gate1-site',
        tags: ['social-composer', 'messaging', 'rich-editor-outside-form'],
      },
      {
        fieldId: 'wa-search',
        description: 'WhatsApp Web chat search blocked by Gate 1 & Gate 2',
        sampleValue: 'Family Group',
        expectedDraftSave: false,
        expectedProfileKey: null,
        expectedReason: 'reject-gate1-site',
        tags: ['social-composer', 'search'],
      },
    ],
  },
  {
    id: 'dev-social-code-editors',
    split: 'dev',
    category: 'social-composer',
    title: 'Playground — CodeSandbox',
    url: 'https://codesandbox.io/s/synthetic-app',
    html: `
      <main>
        <div class="monaco-editor">
          <textarea class="inputarea" aria-label="Editor content" data-corpus-id="ed-monaco"></textarea>
        </div>
        <div class="cm-editor">
          <div class="cm-content" contenteditable="true" data-corpus-id="ed-codemirror"></div>
        </div>
        <div class="ProseMirror" contenteditable="true" data-corpus-id="ed-prosemirror-outside"></div>
      </main>
    `,
    fields: [
      {
        fieldId: 'ed-monaco',
        description: 'Monaco code editor must never be captured (Gate 1 & Gate 2)',
        sampleValue: 'export function sum(a: number, b: number): number { return a + b; }',
        expectedDraftSave: false,
        expectedProfileKey: null,
        expectedReason: 'reject-gate1-site',
        tags: ['social-composer', 'code-editor'],
      },
      {
        fieldId: 'ed-codemirror',
        description: 'CodeMirror editor must never be captured (Gate 1 & Gate 2)',
        sampleValue: 'const greeting = "hello world from codemirror editor widget";',
        expectedDraftSave: false,
        expectedProfileKey: null,
        expectedReason: 'reject-gate1-site',
        tags: ['social-composer', 'code-editor', 'rich-editor-outside-form'],
      },
      {
        fieldId: 'ed-prosemirror-outside',
        description: 'ProseMirror editor outside a form must be rejected by Gate 2',
        sampleValue: 'Meeting notes from sprint planning on Monday morning with engineering.',
        expectedDraftSave: false,
        expectedProfileKey: null,
        expectedReason: 'reject-gate1-site',
        tags: ['social-composer', 'rich-editor-outside-form'],
      },
    ],
  },

  // =========================================================================
  // 9. IFRAMES (2 dev pages)
  // =========================================================================
  {
    id: 'dev-iframe-greenhouse-embed',
    split: 'dev',
    category: 'iframe',
    title: 'Greenhouse Embedded Application Frame',
    url: 'https://boards.greenhouse.io/embed/job_app?for=acme&token=99102',
    isIframe: true,
    html: `
      <form id="embed_app_form">
        <label for="if_first">First Name</label>
        <input id="if_first" name="first_name" autocomplete="given-name" data-corpus-id="if-gh-first" />

        <label for="if_last">Last Name</label>
        <input id="if_last" name="last_name" autocomplete="family-name" data-corpus-id="if-gh-last" />

        <label for="if_email">Email</label>
        <input id="if_email" name="email" type="email" autocomplete="email" data-corpus-id="if-gh-email" />

        <label for="if_li">LinkedIn URL</label>
        <input id="if_li" name="linkedin" type="url" data-corpus-id="if-gh-linkedin" />

        <label for="if_why">Why are you interested in this role?</label>
        <textarea id="if_why" name="why_role" data-corpus-id="if-gh-why"></textarea>
      </form>
    `,
    fields: [
      {
        fieldId: 'if-gh-first',
        description: 'Embedded Greenhouse iframe First Name',
        sampleValue: 'Tariq',
        expectedDraftSave: false,
        expectedProfileKey: 'firstName',
        expectedReason: 'allow-profile',
        tags: ['iframe', 'job-platform', 'name'],
      },
      {
        fieldId: 'if-gh-last',
        description: 'Embedded Greenhouse iframe Last Name',
        sampleValue: 'Javed',
        expectedDraftSave: false,
        expectedProfileKey: 'lastName',
        expectedReason: 'allow-profile',
        tags: ['iframe', 'job-platform', 'name'],
      },
      {
        fieldId: 'if-gh-email',
        description: 'Embedded Greenhouse iframe Email',
        sampleValue: 'tariq.javed@example.com',
        expectedDraftSave: false,
        expectedProfileKey: 'email',
        expectedReason: 'allow-profile',
        tags: ['iframe', 'job-platform', 'contact'],
      },
      {
        fieldId: 'if-gh-linkedin',
        description: 'Embedded Greenhouse iframe LinkedIn',
        sampleValue: 'https://linkedin.com/in/tariqjaved',
        expectedDraftSave: false,
        expectedProfileKey: 'linkedin',
        expectedNormalizedValue: 'https://linkedin.com/in/tariqjaved',
        expectedReason: 'allow-profile',
        tags: ['iframe', 'job-platform', 'links'],
      },
      {
        fieldId: 'if-gh-why',
        description: 'Embedded Greenhouse iframe long application answer (>=30 chars)',
        sampleValue:
          'I enjoy building accessible developer tools and have contributed patches to several open-source TypeScript projects.',
        expectedDraftSave: true,
        expectedProfileKey: null,
        expectedReason: 'allow-draft',
        tags: ['iframe', 'job-platform', 'long-answer'],
      },
    ],
  },
  {
    id: 'dev-iframe-chat-and-otp',
    split: 'dev',
    category: 'iframe',
    title: 'Support Widget & 3DS Verification Frame',
    url: 'https://widget.supportdesk.example/embed/chat',
    isIframe: true,
    html: `
      <div class="intercom-composer">
        <textarea placeholder="Write a message..." data-corpus-id="if-chat-box"></textarea>
        <button type="button">Send</button>
      </div>
      <div class="otp-challenge">
        <label for="if_otp">Enter verification code</label>
        <input id="if_otp" name="challenge_code" data-corpus-id="if-otp-code" />
      </div>
    `,
    fields: [
      {
        fieldId: 'if-chat-box',
        description: 'Embedded support chat iframe must be rejected by Gate 2',
        sampleValue: 'Hello, my order tracking link has not updated since Tuesday morning.',
        expectedDraftSave: false,
        expectedProfileKey: null,
        expectedReason: 'reject-gate2-chat-search',
        tags: ['iframe', 'chat-widget'],
      },
      {
        fieldId: 'if-otp-code',
        description: 'Embedded OTP challenge iframe must be rejected by Gate 3',
        sampleValue: '729104',
        expectedDraftSave: false,
        expectedProfileKey: null,
        expectedReason: 'reject-gate3-otp',
        tags: ['iframe', 'otp'],
      },
    ],
  },

  // =========================================================================
  // 10. SINGLE-PAGE APPS (2 dev pages)
  // =========================================================================
  {
    id: 'dev-spa-job-wizard',
    split: 'dev',
    category: 'spa',
    title: 'Careers Portal — Step 2 Application',
    url: 'https://careers.fintech.example/apply#/step/2',
    isSpa: true,
    html: `
      <form data-spa-step="2">
        <label for="spa_full">Full Name</label>
        <input id="spa_full" name="candidateFullName" data-corpus-id="spa-fullname" />

        <label for="spa_email">Email</label>
        <input id="spa_email" name="candidateEmail" type="email" data-corpus-id="spa-email" />

        <label for="spa_phone">Phone</label>
        <input id="spa_phone" name="candidatePhone" type="tel" data-corpus-id="spa-phone" />

        <label for="spa_gh">GitHub Username</label>
        <input id="spa_gh" name="github_user" data-corpus-id="spa-github-user" />

        <label for="spa_cover">Cover letter — Tell us about your engineering impact</label>
        <textarea id="spa_cover" name="cover_letter" data-corpus-id="spa-cover-long"></textarea>
      </form>
    `,
    fields: [
      {
        fieldId: 'spa-fullname',
        description: 'SPA job wizard Full Name',
        sampleValue: 'Hina Shah',
        expectedDraftSave: false,
        expectedProfileKey: 'fullName',
        expectedReason: 'allow-profile',
        tags: ['spa', 'job-platform', 'name'],
      },
      {
        fieldId: 'spa-email',
        description: 'SPA job wizard Email',
        sampleValue: 'hina.shah@example.com',
        expectedDraftSave: false,
        expectedProfileKey: 'email',
        expectedReason: 'allow-profile',
        tags: ['spa', 'job-platform', 'contact'],
      },
      {
        fieldId: 'spa-phone',
        description: 'SPA job wizard Phone',
        sampleValue: '+1 415 555 0142',
        expectedDraftSave: false,
        expectedProfileKey: 'phone',
        expectedReason: 'allow-profile',
        tags: ['spa', 'job-platform', 'contact'],
      },
      {
        fieldId: 'spa-github-user',
        description: 'GitHub username in a GitHub field normalizes cleanly',
        sampleValue: 'hinashah-dev',
        expectedDraftSave: false,
        expectedProfileKey: 'github',
        expectedNormalizedValue: 'https://github.com/hinashah-dev',
        expectedReason: 'allow-profile',
        tags: ['spa', 'links'],
      },
      {
        fieldId: 'spa-cover-long',
        description: 'SPA job wizard cover letter (>=30 chars)',
        sampleValue:
          'Over the past four years I scaled our payments ledger from two million to twenty million monthly transactions.',
        expectedDraftSave: true,
        expectedProfileKey: null,
        expectedReason: 'allow-draft',
        tags: ['spa', 'job-platform', 'long-answer'],
      },
    ],
  },
  {
    id: 'dev-spa-non-form-dashboard',
    split: 'dev',
    category: 'spa',
    title: 'Project Board — TasksApp',
    url: 'https://app.tasksapp.example/boards/sprint-14',
    isSpa: true,
    html: `
      <main>
        <section class="card-detail">
          <label for="tsk_title">Task Title</label>
          <input id="tsk_title" name="task_title" data-corpus-id="spa-task-title" />

          <label for="tsk_tag">Custom Tag</label>
          <input id="tsk_tag" name="board_tag" data-corpus-id="spa-custom-tag" />

          <label for="tsk_comment">Write a comment</label>
          <textarea id="tsk_comment" name="issue_comment" data-corpus-id="spa-issue-comment"></textarea>

          <label for="tsk_random_url">Reference Ticket Link</label>
          <input id="tsk_random_url" name="ticket_url" type="url" data-corpus-id="spa-random-url" />
        </section>
      </main>
    `,
    fields: [
      {
        fieldId: 'spa-task-title',
        description: 'Single non-profile input on a task board fails Gate 4 (not a real personal form)',
        sampleValue: 'Fix responsive padding on settings header',
        expectedDraftSave: false,
        expectedProfileKey: null,
        expectedReason: 'reject-gate4-not-real-form',
        tags: ['spa', 'not-real-form'],
      },
      {
        fieldId: 'spa-custom-tag',
        description: 'Custom tag must never auto-create a custom profile field',
        sampleValue: 'frontend-p1',
        expectedDraftSave: false,
        expectedProfileKey: null,
        expectedReason: 'reject-gate4-not-real-form',
        tags: ['spa', 'custom-field-trap'],
      },
      {
        fieldId: 'spa-issue-comment',
        description: 'Issue comment box rejected by Gate 2 & non-application draft rule',
        sampleValue: 'Can we double-check whether this reproduces in Firefox before merging the PR?',
        expectedDraftSave: false,
        expectedProfileKey: null,
        expectedReason: 'reject-gate2-chat-search',
        tags: ['spa', 'social-composer'],
      },
      {
        fieldId: 'spa-random-url',
        description: 'Random ticket URL must NOT auto-learn into custom or website profile field',
        sampleValue: 'https://jira.company.example/browse/ENG-4021',
        expectedDraftSave: false,
        expectedProfileKey: null,
        expectedReason: 'reject-gate4-not-real-form',
        tags: ['spa', 'custom-field-trap'],
      },
    ],
  },
];
