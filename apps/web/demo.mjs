// Isolated loopback rehearsal. Fabric is opt-in for the browser test only.
import { mkdtempSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';
import { preview } from 'vite';
import { buildServer } from '../api/dist/server.js';
import { loadConfig } from '../api/dist/config.js';

const fabric = process.argv.includes('--test-fabric');
if (fabric && (process.env.OVOTE_FABRIC_REHEARSAL !== '1' ||
    process.env.OVOTE_FABRIC_PEER_ENDPOINT !== '127.0.0.1:7051')) {
  throw new Error('Source the local Fabric rehearsal environment first');
}
const host = '127.0.0.1';
const dir = mkdtempSync(join(tmpdir(), 'ovote-demo-'));
const api = await buildServer({
  config: loadConfig({
    ...(fabric ? Object.fromEntries(Object.entries(process.env).filter(([k]) => k.startsWith('OVOTE_FABRIC_'))) : {}),
    OVOTE_CHAIN_DRIVER: fabric ? 'fabric' : 'memory',
    OVOTE_DB_PATH: join(dir, 'demo.sqlite'),
    OVOTE_LOG_LEVEL: 'error',
    OVOTE_ADMIN_BOOTSTRAP_EMAIL: 'admin@example.test',
    OVOTE_CORS_ORIGINS: 'http://127.0.0.1:5173',
  }),
  mailer: {
    async sendOtp(email, code) {
      if (email.endsWith('@example.test')) console.log('Demo OTP', email, code);
    },
  },
});
let web;
async function stop() {
  web?.httpServer.close();
  web?.httpServer.closeAllConnections();
  await api.close();
  rmSync(dir, { recursive: true, force: true });
}
try {
  const target = await api.listen({ host, port: 0 });
  web = await preview({
    root: fileURLToPath(new URL('.', import.meta.url)),
    configFile: false,
    preview: { host, port: 5173, strictPort: true, proxy: {
      '/api/': { target, rewrite: path => path.slice(4) },
    } },
  });
  console.log('Demo ready at http://127.0.0.1:5173 — use admin@example.test and other @example.test accounts only. Press Ctrl+C to stop. Fabric test elections persist.');
  for (const sig of ['SIGINT', 'SIGTERM']) process.once(sig, stop);
} catch (err) {
  await stop();
  throw err;
}
