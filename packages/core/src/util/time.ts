const fmt = new Intl.DateTimeFormat('en-US', {
  timeZone: 'America/Los_Angeles',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
  hourCycle: 'h23',
});

function parts(ts: number): Record<string, string> {
  return Object.fromEntries(fmt.formatToParts(new Date(ts)).map((p) => [p.type, p.value]));
}

/** YYYY-MM-DD in America/Los_Angeles. */
export function pacificDay(ts: number): string {
  const p = parts(ts);
  return `${p.year}-${p.month}-${p.day}`;
}

/** Epoch ms of the next 00:00:00 America/Los_Angeles strictly after ts. DST-safe. */
export function nextPacificMidnight(ts: number): number {
  const p = parts(ts);
  const secs = Number(p.hour) * 3600 + Number(p.minute) * 60 + Number(p.second);
  let candidate = ts - (ts % 1000) - secs * 1000 + 86_400_000;
  for (let i = 0; i < 3; i++) {
    const q = parts(candidate);
    const off = Number(q.hour) * 3600 + Number(q.minute) * 60 + Number(q.second);
    if (off === 0) break;
    candidate -= (off > 43_200 ? off - 86_400 : off) * 1000;
  }
  return candidate;
}
