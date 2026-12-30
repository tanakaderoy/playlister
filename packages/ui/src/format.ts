const DAY_MS = 86_400_000;

const countFormat = new Intl.NumberFormat('en-US');

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

const pad = (n: number) => String(n).padStart(2, '0');

export function formatCount(n: number): string {
  return countFormat.format(n);
}

export function formatTrackDuration(ms?: number): string {
  if (ms === undefined) return '';
  const total = Math.floor(ms / 1000);
  const hours = Math.floor(total / 3600);
  const minutes = Math.floor((total % 3600) / 60);
  const seconds = pad(total % 60);
  return hours > 0 ? `${hours}:${pad(minutes)}:${seconds}` : `${minutes}:${seconds}`;
}

export function formatEta(seconds?: number): string {
  if (seconds === undefined) return 'Estimating…';
  if (seconds < 90) return 'about 1 min';
  if (seconds < 3600) return `about ${Math.round(seconds / 60)} min`;
  return `about ${Math.round(seconds / 3600)} h`;
}

export function formatElapsed(ms: number): string {
  const total = Math.floor(ms / 1000);
  const hours = Math.floor(total / 3600);
  const minutes = Math.floor((total % 3600) / 60);
  if (hours > 0) return `${hours} h ${minutes} min`;
  if (minutes > 0) return `${minutes} min ${total % 60} s`;
  return `${total} s`;
}

export function formatResumeAt(resumeAt: number, now: number): string {
  const resume = new Date(resumeAt);
  const today = new Date(now);
  const tomorrow = new Date(today.getFullYear(), today.getMonth(), today.getDate() + 1);
  const time = `${pad(resume.getHours())}:${pad(resume.getMinutes())}`;

  if (resume.toDateString() === today.toDateString()) return `continues at ${time}`;
  if (resume.toDateString() === tomorrow.toDateString()) return `continues tomorrow at ${time}`;
  return `continues on ${resume.getDate()} ${MONTHS[resume.getMonth()]} at ${time}`;
}

export function formatRelativeDays(ts: number, now: number): string {
  const days = Math.floor((now - ts) / DAY_MS);
  return days < 1 ? 'today' : `${days} d ago`;
}

export function percent(value: number): string {
  return `${Math.round(value * 100)}%`;
}
