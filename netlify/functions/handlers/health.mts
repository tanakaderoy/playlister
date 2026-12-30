import type { Config } from '@netlify/functions';
import { handler, json } from '../lib/http';

export default handler('health', async () =>
  json({ ok: true, version: process.env.COMMIT_REF ?? 'dev' }),
);

export const config: Config = { path: '/api/health' };
