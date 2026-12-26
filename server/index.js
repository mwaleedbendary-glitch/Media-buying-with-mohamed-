import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { openDb } from './db/index.js';
import { loadJwtSecret } from './lib/auth.js';
import { createApp } from './app.js';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
if (fs.existsSync(path.join(root, '.env'))) process.loadEnvFile(path.join(root, '.env'));
const dataDir = process.env.DATA_DIR || path.join(root, 'data');
const db = openDb(path.join(dataDir, 'app.db'));
const app = createApp(db, loadJwtSecret(dataDir), { dataDir });

const port = Number(process.env.PORT) || 3000;
const server = app.listen(port, () => console.log(`MediaBuyer OS running on http://localhost:${port}`));
server.on('error', (e) => { console.error(e.code === 'EADDRINUSE' ? `Port ${port} is already in use. Set PORT to another value.` : e.message); process.exit(1); });

// Optional background sync for projects that enabled it. Failures are logged in sync_logs, never silent.
const hours = process.env.AUTO_SYNC_HOURS === undefined ? 6 : Number(process.env.AUTO_SYNC_HOURS);
if (hours > 0) {
  const timer = setInterval(() => app.locals.autoSync?.().catch((e) => console.error('auto-sync failed:', e.message)), hours * 3600 * 1000);
  timer.unref();
}
