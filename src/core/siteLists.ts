/**
 * Smart Capture Gate 1 & Gate 4 — Single Data File for Site Lists.
 *
 * Gate 1: Sites where FormUndo is OFF by default (AI chats, search engines, webmail,
 * messaging, banking, and code editors). Users can override Gate 1 per-site with
 * "Always help on this site", which NEVER overrides Gate 3 (secrets/OTP/cards/IDs).
 *
 * Gate 4: Known job application & admissions platforms where forms are trusted even
 * when a step shows only a single field or long application question.
 */

export type DefaultOffSiteCategory =
  | 'ai-chat'
  | 'search'
  | 'webmail'
  | 'messaging'
  | 'banking'
  | 'code-editor';

export interface SiteRule {
  /** Exact hostname or suffix (e.g. 'chatgpt.com' matches 'chatgpt.com' and 'www.chatgpt.com'). */
  host: string;
  /** Optional path prefixes; if omitted, the entire host matches. */
  pathPrefixes?: readonly string[];
}

export interface DefaultOffSiteMatch {
  category: DefaultOffSiteCategory;
  rule: string;
}

export const DEFAULT_OFF_SITE_LIST: Readonly<Record<DefaultOffSiteCategory, readonly SiteRule[]>> = {
  'ai-chat': [
    { host: 'chatgpt.com' },
    { host: 'chat.openai.com' },
    { host: 'claude.ai' },
    { host: 'gemini.google.com' },
    { host: 'aistudio.google.com' },
    { host: 'perplexity.ai' },
    { host: 'poe.com' },
    { host: 'copilot.microsoft.com' },
    { host: 'chat.deepseek.com' },
    { host: 'grok.com' },
    { host: 'chat.mistral.ai' },
    { host: 'you.com' },
    { host: 'character.ai' },
    { host: 'meta.ai' },
  ],
  search: [
    { host: 'google.com', pathPrefixes: ['/', '/search', '/webhp'] },
    { host: 'bing.com' },
    { host: 'duckduckgo.com' },
    { host: 'search.yahoo.com' },
    { host: 'search.brave.com' },
    { host: 'kagi.com' },
    { host: 'ecosia.org' },
    { host: 'startpage.com' },
    { host: 'yandex.com', pathPrefixes: ['/search'] },
  ],
  webmail: [
    { host: 'mail.google.com' },
    { host: 'outlook.live.com' },
    { host: 'outlook.office.com' },
    { host: 'outlook.office365.com' },
    { host: 'mail.yahoo.com' },
    { host: 'mail.proton.me' },
    { host: 'mail.protonmail.com' },
    { host: 'mail.zoho.com' },
    { host: 'fastmail.com' },
    { host: 'app.fastmail.com' },
    { host: 'icloud.com', pathPrefixes: ['/mail'] },
  ],
  messaging: [
    { host: 'web.whatsapp.com' },
    { host: 'web.telegram.org' },
    { host: 'messenger.com' },
    { host: 'messages.google.com' },
    { host: 'discord.com', pathPrefixes: ['/channels', '/app'] },
    { host: 'app.slack.com' },
    { host: 'teams.microsoft.com' },
    { host: 'teams.live.com' },
    { host: 'chat.google.com' },
    { host: 'signal.org' },
  ],
  banking: [
    { host: 'meezanbank.com' },
    { host: 'hbl.com' },
    { host: 'ubldigital.com' },
    { host: 'mcb.com.pk' },
    { host: 'abl.com' },
    { host: 'bankalfalah.com' },
    { host: 'nayapay.com' },
    { host: 'sadapay.pk' },
    { host: 'jazzcash.com.pk' },
    { host: 'easypaisa.com.pk' },
    { host: 'chase.com' },
    { host: 'bankofamerica.com' },
    { host: 'wellsfargo.com' },
    { host: 'citibank.com' },
    { host: 'capitalone.com' },
    { host: 'hsbc.com' },
    { host: 'barclays.co.uk' },
    { host: 'revolut.com' },
    { host: 'wise.com' },
    { host: 'paypal.com' },
    { host: 'checkout.stripe.com' },
    { host: 'pay.google.com' },
  ],
  'code-editor': [
    { host: 'vscode.dev' },
    { host: 'insiders.vscode.dev' },
    { host: 'github.dev' },
    { host: 'codesandbox.io' },
    { host: 'stackblitz.com' },
    { host: 'replit.com' },
    { host: 'codepen.io' },
    { host: 'jsfiddle.net' },
    { host: 'playcode.io' },
    { host: 'gitpod.io' },
    { host: 'colab.research.google.com' },
  ],
};

const BANKING_SUBDOMAIN_RE =
  /^(?:e?banking|i?banking|onlinebanking|netbanking|internetbanking|mybank|securebank|digitalbanking)\./i;

export const KNOWN_APPLICATION_PLATFORMS: readonly SiteRule[] = [
  { host: 'greenhouse.io' },
  { host: 'lever.co' },
  { host: 'myworkdayjobs.com' },
  { host: 'ashbyhq.com' },
  { host: 'smartrecruiters.com' },
  { host: 'apply.indeed.com' },
  { host: 'linkedin.com', pathPrefixes: ['/jobs'] },
  { host: 'taleo.net' },
  { host: 'icims.com' },
  { host: 'bamboohr.com', pathPrefixes: ['/careers', '/jobs'] },
  { host: 'breezy.hr' },
  { host: 'recruitee.com' },
  { host: 'jobvite.com' },
  { host: 'apply.workable.com' },
  { host: 'applytojob.com' },
  { host: 'rippling.com', pathPrefixes: ['/careers', '/jobs'] },
  { host: 'wellfound.com', pathPrefixes: ['/jobs'] },
  { host: 'eportal.hec.gov.pk' },
];

const ADMISSIONS_HOST_OR_PATH_RE =
  /(?:^|\.)(?:ug?admissions?|admission|apply|scholarships?|fellowship|careers)\.|\/(?:apply|application|admissions?|scholarship|careers|jobs)\b/i;

function matchesSiteRule(hostname: string, pathname: string, rule: SiteRule): boolean {
  const host = hostname.toLowerCase();
  const target = rule.host.toLowerCase();
  const hostMatch = host === target || host.endsWith(`.${target}`);
  if (!hostMatch) return false;
  if (!rule.pathPrefixes || rule.pathPrefixes.length === 0) return true;
  const lowerPath = pathname.toLowerCase();
  return rule.pathPrefixes.some((prefix) => {
    const p = prefix.toLowerCase();
    if (p === '/') return lowerPath === '/' || lowerPath === '';
    return lowerPath === p || lowerPath.startsWith(`${p}/`) || lowerPath.startsWith(`${p}?`);
  });
}

export function matchDefaultOffSite(urlString: string): DefaultOffSiteMatch | null {
  let parsed: URL;
  try {
    parsed = new URL(urlString);
  } catch {
    return null;
  }

  const host = parsed.hostname.toLowerCase();
  const path = parsed.pathname || '/';

  if (BANKING_SUBDOMAIN_RE.test(host)) {
    return { category: 'banking', rule: 'banking-subdomain' };
  }

  for (const category of Object.keys(DEFAULT_OFF_SITE_LIST) as DefaultOffSiteCategory[]) {
    for (const rule of DEFAULT_OFF_SITE_LIST[category]) {
      if (matchesSiteRule(host, path, rule)) {
        return {
          category,
          rule: rule.pathPrefixes ? `${rule.host}${rule.pathPrefixes[0]}` : rule.host,
        };
      }
    }
  }

  return null;
}

export function isKnownApplicationPlatform(urlString: string): boolean {
  let parsed: URL;
  try {
    parsed = new URL(urlString);
  } catch {
    return false;
  }

  const host = parsed.hostname.toLowerCase();
  const path = parsed.pathname || '/';

  for (const rule of KNOWN_APPLICATION_PLATFORMS) {
    if (matchesSiteRule(host, path, rule)) {
      return true;
    }
  }

  // University / scholarship admissions portals (.edu, .edu.pk, .ac.uk, etc.)
  if (/(?:\.edu(?:\.[a-z]{2})?|\.ac\.[a-z]{2})$/i.test(host) && ADMISSIONS_HOST_OR_PATH_RE.test(`${host}${path}`)) {
    return true;
  }

  return false;
}
