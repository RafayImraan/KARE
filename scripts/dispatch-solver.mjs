if (process.env.NODE_ENV !== 'production' && typeof process.loadEnvFile === 'function') {
  try { process.loadEnvFile('.env'); } catch (error) { if (error.code !== 'ENOENT') throw error; }
}
const origin = (process.env.KARE_API_ORIGIN || 'http://127.0.0.1:8788').replace(/\/$/, '');
const token = process.env.KARE_SOLVER_WORKER_TOKEN || process.env.KARE_WEBHOOK_WORKER_TOKEN || (process.env.NODE_ENV !== 'production' ? 'kare-local-development-worker-token-rotate-for-shared-hosts' : '');
if (token.length < 32) throw Error('Set KARE_SOLVER_WORKER_TOKEN (or KARE_WEBHOOK_WORKER_TOKEN) to at least 32 characters.');
let stopped = false;
for (const signal of ['SIGINT', 'SIGTERM']) process.on(signal, () => { stopped = true; });
console.log(`Kare intent solver worker polling ${origin}`);
while (!stopped) {
  try {
    const response = await fetch(`${origin}/api/solver/dispatch`, { method: 'POST', headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' }, body: '{}', signal: AbortSignal.timeout(30000) });
    if (!response.ok) console.error(`Solver dispatch returned HTTP ${response.status}`);
    else { const result = await response.json(); if (result.processed) console.log(`Processed ${result.processed} settlement intent(s).`); }
  } catch (error) { console.error(`Solver dispatch failed: ${error.message}`); }
  if (!stopped) await new Promise(resolve => setTimeout(resolve, 5000));
}
