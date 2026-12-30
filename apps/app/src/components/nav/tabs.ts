import type { FeatherName } from '@playlister/ui';

/** The three top-level destinations, shared by the bottom tab bar and the sidebar. */
export const NAV_ITEMS = [
  { name: 'index', href: '/', label: 'Home', icon: 'home' },
  { name: 'history', href: '/history', label: 'History', icon: 'clock' },
  { name: 'settings', href: '/settings', label: 'Settings', icon: 'settings' },
] as const satisfies readonly { name: string; href: string; label: string; icon: FeatherName }[];
