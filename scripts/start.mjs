// One command to run everything: builds the UI on first run (or when missing), loads .env, starts the server.
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
process.chdir(root);
if (fs.existsSync('.env')) process.loadEnvFile('.env');

const major = Number(process.versions.node.split('.')[0]);
if (major < 22) { console.error(`Node 22 or newer is required (found ${process.versions.node}).`); process.exit(1); }

if (!fs.existsSync('web/dist/index.html')) {
  if (!fs.existsSync('node_modules/vite')) { console.error('Dependencies are missing. Run: npm install'); process.exit(1); }
  console.log('Building the web interface (first run)…');
  const r = spawnSync('npx', ['vite', 'build', 'web'], { stdio: 'inherit', shell: process.platform === 'win32' });
  if (r.status !== 0) { console.error('UI build failed.'); process.exit(r.status ?? 1); }
}
await import('../server/index.js');
