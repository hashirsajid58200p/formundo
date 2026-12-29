import React from 'react';
import { BRAND_LOGO_DATA_URL } from './brandLogo';

interface IconProps {
  size?: number;
  className?: string;
}

export const SUPPORT_LINKS = {
  website: 'https://formundo.xyz',
  issues: 'https://github.com/hashirsajid58200p/formundo/issues/new',
  patreon: 'https://www.patreon.com/c/HashirSajid',
  x: 'https://x.com/hs58200p',
  discord: 'https://discord.com/users/1348037205976940547',
  github: 'https://github.com/hashirsajid58200p',
} as const;

/**
 * High-res FormUndo brand icon for extension pages (Popup & Options).
 */
export function BrandMark({ size = 22, className }: IconProps): React.ReactElement {
  return (
    <img
      src="/icons/icon-128.png"
      width={size}
      height={size}
      alt=""
      aria-hidden="true"
      className={className}
      style={{ display: 'block', flexShrink: 0, borderRadius: Math.round(size * 0.22) }}
    />
  );
}

/**
 * FormUndo mascot brand mark (inlined PNG data URI for Shadow DOM content scripts
 * + filled Iconify-grade UI icons for strict MV3 zero-network CSP).
 */
export function VaultLogoIcon({ size = 20, className }: IconProps): React.ReactElement {
  return (
    <img
      src={BRAND_LOGO_DATA_URL}
      width={size}
      height={size}
      alt=""
      aria-hidden="true"
      className={className}
      style={{ display: 'block', flexShrink: 0, borderRadius: Math.round(size * 0.22) }}
    />
  );
}

/** Filled restore / undo-loop icon */
export function RestoreIcon({ size = 16, className }: IconProps): React.ReactElement {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="currentColor" aria-hidden="true" className={className}>
      <path d="M12 4a8 8 0 1 1-7.45 10.94 1.15 1.15 0 1 1 2.14-.84A5.7 5.7 0 1 0 12 6.3a5.65 5.65 0 0 0-3.9 1.56l1.48 1.48A.8.8 0 0 1 9 10.7H4.2a.8.8 0 0 1-.8-.8V5.1a.8.8 0 0 1 1.37-.56l1.68 1.68A7.96 7.96 0 0 1 12 4Z" />
    </svg>
  );
}

/** Filled history / clock-rewind icon */
export function HistoryIcon({ size = 16, className }: IconProps): React.ReactElement {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="currentColor" aria-hidden="true" className={className}>
      <path d="M12 2.5A9.5 9.5 0 1 1 2.5 12c0-.62.5-1.12 1.12-1.12s1.13.5 1.13 1.12A7.25 7.25 0 1 0 12 4.75c-2.06 0-3.92.86-5.24 2.24l1.45 1.45a.7.7 0 0 1-.5 1.2H3.6a.7.7 0 0 1-.7-.7V4.82a.7.7 0 0 1 1.2-.5l1.08 1.08A9.47 9.47 0 0 1 12 2.5Zm-.9 4.75c.62 0 1.12.5 1.12 1.13v3.34l2.48 1.45a1.12 1.12 0 1 1-1.14 1.94l-3.03-1.78a1.13 1.13 0 0 1-.55-.97V8.38c0-.62.5-1.13 1.12-1.13Z" />
    </svg>
  );
}

/** Filled padlock icon */
export function LockIcon({ size = 16, className }: IconProps): React.ReactElement {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="currentColor" aria-hidden="true" className={className}>
      <path d="M12 2a5 5 0 0 0-5 5v3H6a2.5 2.5 0 0 0-2.5 2.5v7A2.5 2.5 0 0 0 6 22h12a2.5 2.5 0 0 0 2.5-2.5v-7A2.5 2.5 0 0 0 18 10h-1V7a5 5 0 0 0-5-5Zm-2.75 8V7a2.75 2.75 0 1 1 5.5 0v3h-5.5Zm2.75 4a1.6 1.6 0 0 1 .9 2.92v1.33a.9.9 0 1 1-1.8 0v-1.33A1.6 1.6 0 0 1 12 14Z" />
    </svg>
  );
}

/** Filled unlocked padlock icon */
export function UnlockIcon({ size = 16, className }: IconProps): React.ReactElement {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="currentColor" aria-hidden="true" className={className}>
      <path d="M12 2a5 5 0 0 0-5 5v3H6a2.5 2.5 0 0 0-2.5 2.5v7A2.5 2.5 0 0 0 6 22h12a2.5 2.5 0 0 0 2.5-2.5v-7A2.5 2.5 0 0 0 18 10H9.25V7a2.75 2.75 0 0 1 5.26-1.1 1.12 1.12 0 1 0 2.06-.89A5 5 0 0 0 12 2Zm0 12a1.6 1.6 0 0 1 .9 2.92v1.33a.9.9 0 1 1-1.8 0v-1.33A1.6 1.6 0 0 1 12 14Z" />
    </svg>
  );
}

/** Filled shield-check icon */
export function ShieldIcon({ size = 16, className }: IconProps): React.ReactElement {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="currentColor" aria-hidden="true" className={className}>
      <path d="M12 2.25c.28 0 .56.08.8.23 2.05 1.29 4.53 2.13 7.25 2.4.76.08 1.35.72 1.35 1.49v5.48c0 5.31-3.65 8.67-8.77 10.04a2.4 2.4 0 0 1-1.26 0C6.25 20.52 2.6 17.16 2.6 11.85V6.37c0-.77.59-1.41 1.35-1.49 2.72-.27 5.2-1.11 7.25-2.4.24-.15.52-.23.8-.23Zm3.68 7.05a1.1 1.1 0 0 0-1.56 0l-3.04 3.04-1.2-1.2a1.1 1.1 0 1 0-1.56 1.56l1.98 1.98a1.1 1.1 0 0 0 1.56 0l3.82-3.82a1.1 1.1 0 0 0 0-1.56Z" />
    </svg>
  );
}

/** Filled copy icon */
export function CopyIcon({ size = 16, className }: IconProps): React.ReactElement {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="currentColor" aria-hidden="true" className={className}>
      <path d="M9.5 7A2.5 2.5 0 0 0 7 9.5v10A2.5 2.5 0 0 0 9.5 22h10a2.5 2.5 0 0 0 2.5-2.5v-10A2.5 2.5 0 0 0 19.5 7h-10ZM4.5 2A2.5 2.5 0 0 0 2 4.5v10A2.5 2.5 0 0 0 4.5 17H5V9.5A4.5 4.5 0 0 1 9.5 5H17v-.5A2.5 2.5 0 0 0 14.5 2h-10Z" />
    </svg>
  );
}

/** Filled trash icon */
export function TrashIcon({ size = 16, className }: IconProps): React.ReactElement {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="currentColor" aria-hidden="true" className={className}>
      <path d="M9.5 2.5A2 2 0 0 0 7.5 4.5V5H4a1.1 1.1 0 1 0 0 2.2h.6l.96 12.15A2.75 2.75 0 0 0 8.3 21.9h7.4a2.75 2.75 0 0 0 2.74-2.55L19.4 7.2h.6a1.1 1.1 0 1 0 0-2.2h-3.5v-.5a2 2 0 0 0-2-2h-5Zm.2 2.5v-.5h4.6V5H9.7Zm.3 5.2a1 1 0 0 1 1 1v6.2a1 1 0 1 1-2 0v-6.2a1 1 0 0 1 1-1Zm4 0a1 1 0 0 1 1 1v6.2a1 1 0 1 1-2 0v-6.2a1 1 0 0 1 1-1Z" />
    </svg>
  );
}

/** Bold filled close icon */
export function CloseIcon({ size = 16, className }: IconProps): React.ReactElement {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="currentColor" aria-hidden="true" className={className}>
      <path d="M6.22 6.22a1.25 1.25 0 0 1 1.77 0L12 10.23l4.01-4.01a1.25 1.25 0 1 1 1.77 1.77L13.77 12l4.01 4.01a1.25 1.25 0 1 1-1.77 1.77L12 13.77l-4.01 4.01a1.25 1.25 0 1 1-1.77-1.77L10.23 12 6.22 7.99a1.25 1.25 0 0 1 0-1.77Z" />
    </svg>
  );
}

/** Filled search magnifier icon */
export function SearchIcon({ size = 16, className }: IconProps): React.ReactElement {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="currentColor" aria-hidden="true" className={className}>
      <path d="M10.75 2.75a8 8 0 1 0 4.86 14.36l3.94 3.94a1.25 1.25 0 0 0 1.77-1.77l-3.94-3.94a8 8 0 0 0-6.63-12.59Zm-5.5 8a5.5 5.5 0 1 1 11 0 5.5 5.5 0 0 1-11 0Z" />
    </svg>
  );
}

/** Filled pause icon */
export function PauseIcon({ size = 16, className }: IconProps): React.ReactElement {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="currentColor" aria-hidden="true" className={className}>
      <rect x="5.5" y="4" width="4.75" height="16" rx="1.5" />
      <rect x="13.75" y="4" width="4.75" height="16" rx="1.5" />
    </svg>
  );
}

/** Filled play icon */
export function PlayIcon({ size = 16, className }: IconProps): React.ReactElement {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="currentColor" aria-hidden="true" className={className}>
      <path d="M6.4 4.28A1.5 1.5 0 0 1 8.7 3l11.2 6.72a1.5 1.5 0 0 1 0 2.56L8.7 19a1.5 1.5 0 0 1-2.3-1.28V4.28Z" />
    </svg>
  );
}

/** Filled settings gear icon */
export function SettingsIcon({ size = 16, className }: IconProps): React.ReactElement {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="currentColor" aria-hidden="true" className={className}>
      <path d="M10.42 2.25a1.8 1.8 0 0 0-1.76 1.44l-.28 1.38a7.4 7.4 0 0 0-1.64.95l-1.34-.45a1.8 1.8 0 0 0-2.12.82L1.7 9.13a1.8 1.8 0 0 0 .37 2.24l1.06.93a7.6 7.6 0 0 0 0 1.4l-1.06.93a1.8 1.8 0 0 0-.37 2.24l1.58 2.74a1.8 1.8 0 0 0 2.12.82l1.34-.45c.51.38 1.06.7 1.64.95l.28 1.38a1.8 1.8 0 0 0 1.76 1.44h3.16a1.8 1.8 0 0 0 1.76-1.44l.28-1.38a7.4 7.4 0 0 0 1.64-.95l1.34.45a1.8 1.8 0 0 0 2.12-.82l1.58-2.74a1.8 1.8 0 0 0-.37-2.24l-1.06-.93a7.6 7.6 0 0 0 0-1.4l1.06-.93a1.8 1.8 0 0 0 .37-2.24l-1.58-2.74a1.8 1.8 0 0 0-2.12-.82l-1.34.45a7.4 7.4 0 0 0-1.64-.95l-.28-1.38a1.8 1.8 0 0 0-1.76-1.44h-3.16ZM12 8.75a3.25 3.25 0 1 1 0 6.5 3.25 3.25 0 0 1 0-6.5Z" />
    </svg>
  );
}

/** Filled sliders / controls icon */
export function SlidersIcon({ size = 16, className }: IconProps): React.ReactElement {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="currentColor" aria-hidden="true" className={className}>
      <path d="M4 5.25a1.15 1.15 0 0 0 0 2.3h7.3a3 3 0 0 0 5.4 0H20a1.15 1.15 0 1 0 0-2.3h-3.3a3 3 0 0 0-5.4 0H4Zm0 5.6a1.15 1.15 0 1 0 0 2.3h1.3a3 3 0 0 0 5.4 0H20a1.15 1.15 0 1 0 0-2.3h-9.3a3 3 0 0 0-5.4 0H4Zm0 5.6a1.15 1.15 0 1 0 0 2.3h9.3a3 3 0 0 0 5.4 0H20a1.15 1.15 0 1 0 0-2.3h-1.3a3 3 0 0 0-5.4 0H4Z" />
    </svg>
  );
}

/** Filled download icon */
export function DownloadIcon({ size = 16, className }: IconProps): React.ReactElement {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="currentColor" aria-hidden="true" className={className}>
      <path d="M12 2.75a1.25 1.25 0 0 1 1.25 1.25v8.15l2.36-2.36a1.25 1.25 0 1 1 1.77 1.77l-4.5 4.5a1.25 1.25 0 0 1-1.76 0l-4.5-4.5a1.25 1.25 0 1 1 1.77-1.77l2.36 2.36V4A1.25 1.25 0 0 1 12 2.75ZM4.25 16a1.25 1.25 0 0 1 1.25 1.25v1.5h13v-1.5a1.25 1.25 0 1 1 2.5 0v2a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-2A1.25 1.25 0 0 1 4.25 16Z" />
    </svg>
  );
}

/** Filled upload icon */
export function UploadIcon({ size = 16, className }: IconProps): React.ReactElement {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="currentColor" aria-hidden="true" className={className}>
      <path d="M11.12 3.37a1.25 1.25 0 0 1 1.76 0l4.5 4.5a1.25 1.25 0 1 1-1.77 1.77l-2.36-2.36v8.22a1.25 1.25 0 1 1-2.5 0V7.28L8.39 9.64a1.25 1.25 0 1 1-1.77-1.77l4.5-4.5ZM4.25 16a1.25 1.25 0 0 1 1.25 1.25v1.5h13v-1.5a1.25 1.25 0 1 1 2.5 0v2a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-2A1.25 1.25 0 0 1 4.25 16Z" />
    </svg>
  );
}

/** Bold filled chevron down */
export function ChevronDownIcon({ size = 16, className }: IconProps): React.ReactElement {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="currentColor" aria-hidden="true" className={className}>
      <path d="M5.47 8.47a1.25 1.25 0 0 1 1.77 0L12 13.23l4.76-4.76a1.25 1.25 0 1 1 1.77 1.77l-5.65 5.64a1.25 1.25 0 0 1-1.76 0L5.47 10.24a1.25 1.25 0 0 1 0-1.77Z" />
    </svg>
  );
}

/** Bold filled chevron right */
export function ChevronRightIcon({ size = 16, className }: IconProps): React.ReactElement {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="currentColor" aria-hidden="true" className={className}>
      <path d="M8.47 5.47a1.25 1.25 0 0 1 1.77 0l5.64 5.65a1.25 1.25 0 0 1 0 1.76l-5.64 5.65a1.25 1.25 0 1 1-1.77-1.77L13.23 12 8.47 7.24a1.25 1.25 0 0 1 0-1.77Z" />
    </svg>
  );
}

/** Bold filled check icon */
export function CheckIcon({ size = 16, className }: IconProps): React.ReactElement {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="currentColor" aria-hidden="true" className={className}>
      <path d="M20.38 6.12a1.3 1.3 0 0 1 0 1.84l-9.92 9.92a1.3 1.3 0 0 1-1.84 0L3.62 12.88a1.3 1.3 0 1 1 1.84-1.84l4.08 4.08 9-9a1.3 1.3 0 0 1 1.84 0Z" />
    </svg>
  );
}

/** Filled user / profile icon */
export function UserIcon({ size = 16, className }: IconProps): React.ReactElement {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="currentColor" aria-hidden="true" className={className}>
      <path d="M12 2.75a4.5 4.5 0 1 0 0 9 4.5 4.5 0 0 0 0-9Zm0 11c-4.55 0-8.25 2.45-8.25 5.6 0 1.05.85 1.9 1.9 1.9h12.7c1.05 0 1.9-.85 1.9-1.9 0-3.15-3.7-5.6-8.25-5.6Z" />
    </svg>
  );
}

/** Bold filled plus icon */
export function PlusIcon({ size = 16, className }: IconProps): React.ReactElement {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="currentColor" aria-hidden="true" className={className}>
      <path d="M12 4.25a1.25 1.25 0 0 1 1.25 1.25v5.25h5.25a1.25 1.25 0 1 1 0 2.5h-5.25v5.25a1.25 1.25 0 1 1-2.5 0v-5.25H5.5a1.25 1.25 0 1 1 0-2.5h5.25V5.5A1.25 1.25 0 0 1 12 4.25Z" />
    </svg>
  );
}

/** Filled globe icon for website link (https://formundo.xyz) */
export function GlobeIcon({ size = 15, className }: IconProps): React.ReactElement {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="currentColor" aria-hidden="true" className={className}>
      <path d="M12 2a10 10 0 1 0 0 20 10 10 0 0 0 0-20Zm6.93 6h-3.09a15.3 15.3 0 0 0-1.36-3.57A8.03 8.03 0 0 1 18.93 8ZM12 4.04c.83 1.2 1.48 2.54 1.91 3.96h-3.82c.43-1.42 1.08-2.76 1.91-3.96ZM4.26 14A8.2 8.2 0 0 1 4 12c0-.69.09-1.36.26-2h3.38a16.4 16.4 0 0 0-.14 2c0 .68.05 1.35.14 2H4.26Zm.81 2h3.09c.32 1.26.78 2.46 1.36 3.57A8.03 8.03 0 0 1 5.07 16ZM8.16 8H5.07a8.03 8.03 0 0 1 4.45-3.57A15.3 15.3 0 0 0 8.16 8ZM12 19.96c-.83-1.2-1.48-2.54-1.91-3.96h3.82c-.43 1.42-1.08 2.76-1.91 3.96ZM14.34 14H9.66a14.4 14.4 0 0 1-.16-2c0-.69.06-1.35.16-2h4.68c.1.65.16 1.31.16 2s-.06 1.35-.16 2Zm.14 5.57c.58-1.11 1.04-2.31 1.36-3.57h3.09a8.03 8.03 0 0 1-4.45 3.57ZM16.36 14c.09-.65.14-1.32.14-2s-.05-1.35-.14-2h3.38c.17.64.26 1.31.26 2s-.09 1.36-.26 2h-3.38Z" />
    </svg>
  );
}

/** Filled flag icon for Report Issue */
export function FlagIcon({ size = 14, className }: IconProps): React.ReactElement {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="currentColor" aria-hidden="true" className={className}>
      <path d="M5.25 3.25a1.15 1.15 0 0 1 1.15 1.15v.65h11.1a1.25 1.25 0 0 1 1.03 1.96l-1.92 2.79 1.92 2.79a1.25 1.25 0 0 1-1.03 1.96H6.4v5.05a1.15 1.15 0 1 1-2.3 0V4.4a1.15 1.15 0 0 1 1.15-1.15Z" />
    </svg>
  );
}

/** iconify simple-icons:x */
export function XIcon({ size = 14, className }: IconProps): React.ReactElement {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="currentColor" aria-hidden="true" className={className}>
      <path d="M14.234 10.162L22.977 0h-2.072l-7.591 8.824L7.251 0H.258l9.168 13.343L.258 24H2.33l8.016-9.318L16.749 24h6.993zm-2.837 3.299l-.929-1.329L3.076 1.56h3.182l5.965 8.532l.929 1.329l7.754 11.09h-3.182z" />
    </svg>
  );
}

/** iconify simple-icons:discord */
export function DiscordIcon({ size = 15, className }: IconProps): React.ReactElement {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="currentColor" aria-hidden="true" className={className}>
      <path d="M20.317 4.37a19.8 19.8 0 0 0-4.885-1.515a.074.074 0 0 0-.079.037c-.21.375-.444.864-.608 1.25a18.3 18.3 0 0 0-5.487 0a13 13 0 0 0-.617-1.25a.08.08 0 0 0-.079-.037A19.7 19.7 0 0 0 3.677 4.37a.1.1 0 0 0-.032.027C.533 9.046-.32 13.58.099 18.057a.08.08 0 0 0 .031.057a19.9 19.9 0 0 0 5.993 3.03a.08.08 0 0 0 .084-.028a14 14 0 0 0 1.226-1.994a.076.076 0 0 0-.041-.106a13 13 0 0 1-1.872-.892a.077.077 0 0 1-.008-.128a10 10 0 0 0 .372-.292a.07.07 0 0 1 .077-.01c3.928 1.793 8.18 1.793 12.062 0a.07.07 0 0 1 .078.01q.181.149.373.292a.077.077 0 0 1-.006.127a12.3 12.3 0 0 1-1.873.892a.077.077 0 0 0-.041.107c.36.698.772 1.362 1.225 1.993a.08.08 0 0 0 .084.028a19.8 19.8 0 0 0 6.002-3.03a.08.08 0 0 0 .032-.054c.5-5.177-.838-9.674-3.549-13.66a.06.06 0 0 0-.031-.03M8.02 15.33c-1.182 0-2.157-1.085-2.157-2.419c0-1.333.956-2.419 2.157-2.419c1.21 0 2.176 1.096 2.157 2.42c0 1.333-.956 2.418-2.157 2.418m7.975 0c-1.183 0-2.157-1.085-2.157-2.419c0-1.333.955-2.419 2.157-2.419c1.21 0 2.176 1.096 2.157 2.42c0 1.333-.946 2.418-2.157 2.418" />
    </svg>
  );
}

/** iconify simple-icons:github */
export function GitHubIcon({ size = 15, className }: IconProps): React.ReactElement {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="currentColor" aria-hidden="true" className={className}>
      <path d="M12 .297c-6.63 0-12 5.373-12 12c0 5.303 3.438 9.8 8.205 11.385c.6.113.82-.258.82-.577c0-.285-.01-1.04-.015-2.04c-3.338.724-4.042-1.61-4.042-1.61C4.422 18.07 3.633 17.7 3.633 17.7c-1.087-.744.084-.729.084-.729c1.205.084 1.838 1.236 1.838 1.236c1.07 1.835 2.809 1.305 3.495.998c.108-.776.417-1.305.76-1.605c-2.665-.3-5.466-1.332-5.466-5.93c0-1.31.465-2.38 1.235-3.22c-.135-.303-.54-1.523.105-3.176c0 0 1.005-.322 3.3 1.23c.96-.267 1.98-.399 3-.405c1.02.006 2.04.138 3 .405c2.28-1.552 3.285-1.23 3.285-1.23c.645 1.653.24 2.873.12 3.176c.765.84 1.23 1.91 1.23 3.22c0 4.61-2.805 5.625-5.475 5.92c.42.36.81 1.096.81 2.22c0 1.606-.015 2.896-.015 3.286c0 .315.21.69.825.57C20.565 22.092 24 17.592 24 12.297c0-6.627-5.373-12-12-12" />
    </svg>
  );
}
