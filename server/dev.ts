// Development API on port 3001; Vite (npm run dev) proxies /api to it.
import { serve } from '@hono/node-server';
import { createApp } from './app';
import { openDb } from './db';

const port = Number(process.env.API_PORT ?? 3001);
const dbPath = process.env.FUEL_DB_PATH ?? './data/fuel.db';
const db = openDb(dbPath);

serve({ fetch: createApp(db).fetch, port, hostname: '127.0.0.1' }, (info) => {
  console.log(`API de desenvolvimento em http://127.0.0.1:${info.port} (banco: ${dbPath})`);
});
