export const SUPPORTED_LOCALES = ['en', 'es', 'fr', 'de', 'pt_BR', 'ur'] as const;

export type SupportedLocale = (typeof SUPPORTED_LOCALES)[number];

/**
 * Lightweight WebExtension i18n lookup with safe fallback outside browser extension runtime.
 */
export function t(key: string, fallback: string, substitutions?: string | string[]): string {
  try {
    const g = globalThis as unknown as {
      browser?: { i18n?: { getMessage?: (k: string, s?: string | string[]) => string } };
      chrome?: { i18n?: { getMessage?: (k: string, s?: string | string[]) => string } };
    };
    const api = g.browser?.i18n ?? g.chrome?.i18n;
    const msg = api?.getMessage?.(key, substitutions);
    if (msg && msg.trim().length > 0) return msg;
  } catch {
    // Fallback to default English copy
  }
  return fallback;
}
