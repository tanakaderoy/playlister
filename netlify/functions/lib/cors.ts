const DEFAULT_ORIGINS = 'http://127.0.0.1:8081';

/** CORS headers for `req`; only origins listed in `ALLOWED_ORIGINS` are allowed. */
export function corsHeaders(req: Request): Record<string, string> {
  const allowed = (process.env.ALLOWED_ORIGINS || DEFAULT_ORIGINS)
    .split(',')
    .map((origin) => origin.trim())
    .filter(Boolean);
  const origin = req.headers.get('Origin');
  if (!origin || !allowed.includes(origin)) return { Vary: 'Origin' };

  return {
    'Access-Control-Allow-Origin': origin,
    'Access-Control-Allow-Methods': 'GET,POST,OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type, X-YT-Cookie',
    'Access-Control-Max-Age': '86400',
    Vary: 'Origin',
  };
}
