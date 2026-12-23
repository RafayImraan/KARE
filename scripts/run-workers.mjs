if (process.env.NODE_ENV !== 'production' && typeof process.loadEnvFile === 'function') {
  try { process.loadEnvFile('.env'); } catch (error) { if (error.code !== 'ENOENT') throw error; }
}
import { spawn } from 'node:child_process';
const scripts = ['scripts/watch-deposits.mjs', 'scripts/dispatch-solver.mjs', 'scripts/dispatch-webhooks.mjs'];
const children = scripts.map(script => spawn(process.execPath, [script], { stdio: 'inherit', env: process.env }));
let stopping = false;
function stop(signal = 'SIGTERM') { if (stopping) return; stopping = true; for (const child of children) child.kill(signal); }
for (const signal of ['SIGINT', 'SIGTERM']) process.on(signal, () => stop(signal));
for (const child of children) child.on('exit', code => { if (!stopping && code !== 0) stop(); });
await Promise.all(children.map(child => new Promise(resolve => child.once('exit', resolve))));
