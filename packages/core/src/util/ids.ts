/**
 * 20-char id that sorts by creation time: 9 base36 chars of `now`, then 11 random ones.
 * Avoids `crypto`, which Hermes does not provide.
 */
export function newId(now = Date.now(), random = Math.random): string {
  let suffix = '';
  for (let i = 0; i < 11; i++) suffix += Math.floor(random() * 36).toString(36);
  return now.toString(36).padStart(9, '0') + suffix;
}
