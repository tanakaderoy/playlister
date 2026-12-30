import { parseAppleMusicUrl } from '@playlister/core';

// A share often arrives with words around the link, and a typed one without `https://`.
const CANDIDATE = /(?:^|[^\w./-])((?:https?:\/\/)?(?:embed\.)?music\.apple\.com\/[^\s<>"]+)/gi;

/** The first Apple Music playlist link in `text`, without query or trailing punctuation. */
export function findAppleMusicLink(text: string): string | null {
  for (const [, candidate = ''] of text.matchAll(CANDIDATE)) {
    const link = candidate
      .replace(/[?#&].*$/, '')
      .replace(/[)\]}.,;:!']+$/, '')
      // Only the scheme and host: the rest of a link is case-sensitive.
      .replace(/^(?:https?:\/\/)?([^/]+)/i, (_, host: string) => `https://${host.toLowerCase()}`);
    if (parseAppleMusicUrl(link)) return link;
  }
  return null;
}
