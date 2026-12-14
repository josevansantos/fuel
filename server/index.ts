// Production entry: API + built SPA on one port, SQLite in a volume.
import { serve } from '@hono/node-server';
import { createApp } from './app';
import { openDb } from './db';
import { mountSpa } from './lib/spaStatic';

const port = Number(process.env.PORT ?? 3000);
const dbPath = process.env.FUEL_DB_PATH ?? '/data/fuel.db';
const staticRoot = process.env.FUEL_STATIC_ROOT ?? './dist';

const db = openDb(dbPath);
const app = createApp(db, (a) => mountSpa(a, staticRoot));

const server = serve({ fetch: app.fetch, port, hostname: '0.0.0.0' }, (info) => {
  console.log(`Fuel em http://localhost:${info.port} (banco: ${dbPath})`);
});

// Close the database cleanly so the WAL is checkpointed on redeploys.
for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.on(signal, () => {
    server.close();
    db.close();
    process.exit(0);
  });
}
