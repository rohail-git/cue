import type { DomainAccentSettings } from '../types';

export const DEFAULT_DOMAIN_ACCENTS = {
  watch: '#6ec5d4',
  read: '#dfb062',
  play: '#a894e8',
} as const;

export const ACCENT_SWATCHES: Array<{ name: string; hex: string }> = [
  { name: 'Soft Cyan', hex: '#6ec5d4' },
  { name: 'Ice Blue', hex: '#7aa8f8' },
  { name: 'Mint', hex: '#73c9a6' },
  { name: 'Sage', hex: '#8ec983' },
  { name: 'Soft Amber', hex: '#dfb062' },
  { name: 'Peach', hex: '#e89c78' },
  { name: 'Coral Rose', hex: '#e8869a' },
  { name: 'Soft Purple', hex: '#a894e8' },
  { name: 'Orchid', hex: '#d291e6' },
  { name: 'Warm Slate', hex: '#b8c4d4' },
];

export const APPEARANCE_PRESETS: Array<{
  id: string;
  label: string;
  watch: string;
  read: string;
  play: string;
}> = [
  { id: 'default', label: 'Default', watch: '#6ec5d4', read: '#dfb062', play: '#a894e8' },
  { id: 'nordic', label: 'Nordic', watch: '#7aa8f8', read: '#73c9a6', play: '#b8c4d4' },
  { id: 'sunset', label: 'Sunset', watch: '#e89c78', read: '#dfb062', play: '#e8869a' },
  { id: 'arcade', label: 'Arcade', watch: '#54d6e8', read: '#f2b949', play: '#c084fc' },
  { id: 'mono', label: 'Mono', watch: '#c4cdd9', read: '#b4becb', play: '#9da8b8' },
];

export function normalizeHex(raw?: string, fallback: string = DEFAULT_DOMAIN_ACCENTS.watch): string {
  const clean = (raw || '').trim();
  if (/^#[0-9a-fA-F]{6}$/.test(clean)) return clean.toLowerCase();
  return fallback;
}

function linearizeChannel(c255: number): number {
  const srgb = c255 / 255;
  return srgb <= 0.03928 ? srgb / 12.92 : Math.pow((srgb + 0.055) / 1.055, 2.4);
}

/** Picks dark or light ink so button labels stay legible across any custom accent color. */
export function computeReadableInk(hex: string): string {
  const clean = normalizeHex(hex, '#6ec5d4');
  const r = parseInt(clean.slice(1, 3), 16);
  const g = parseInt(clean.slice(3, 5), 16);
  const b = parseInt(clean.slice(5, 7), 16);
  const luminance =
    0.2126 * linearizeChannel(r) +
    0.7152 * linearizeChannel(g) +
    0.0722 * linearizeChannel(b);
  return luminance >= 0.28 ? '#111318' : '#f4f6fa';
}

export function getAccentLabel(hex: string): string {
  const norm = normalizeHex(hex, '');
  if (!norm) return hex;
  const hit = ACCENT_SWATCHES.find((s) => s.hex.toLowerCase() === norm);
  return hit ? hit.name : norm.toUpperCase();
}

export function resolveDomainAccents(accents?: DomainAccentSettings): {
  watch: string;
  read: string;
  play: string;
} {
  return {
    watch: normalizeHex(accents?.watch, DEFAULT_DOMAIN_ACCENTS.watch),
    read: normalizeHex(accents?.read, DEFAULT_DOMAIN_ACCENTS.read),
    play: normalizeHex(accents?.play, DEFAULT_DOMAIN_ACCENTS.play),
  };
}

export function isDefaultDomainAccents(accents?: DomainAccentSettings): boolean {
  const r = resolveDomainAccents(accents);
  return (
    r.watch === DEFAULT_DOMAIN_ACCENTS.watch &&
    r.read === DEFAULT_DOMAIN_ACCENTS.read &&
    r.play === DEFAULT_DOMAIN_ACCENTS.play
  );
}

export function applyDomainAccentsToRoot(accents?: DomainAccentSettings): void {
  if (typeof document === 'undefined') return;
  const r = resolveDomainAccents(accents);
  const rootStyle = document.documentElement.style;
  rootStyle.setProperty('--accent-watch', r.watch);
  rootStyle.setProperty('--accent-watch-ink', computeReadableInk(r.watch));
  rootStyle.setProperty('--accent-read', r.read);
  rootStyle.setProperty('--accent-read-ink', computeReadableInk(r.read));
  rootStyle.setProperty('--accent-play', r.play);
  rootStyle.setProperty('--accent-play-ink', computeReadableInk(r.play));
}
