// Demo state store: Upstash/Vercel KV (free REST) when configured, else in-memory.
import { randomUUID } from 'node:crypto';
const KEY = 'kare:demo:state';
const LOCK = 'kare:demo:state:lock';

function redisConfig(env) {
  const url = env.KV_REST_API_URL || env.UPSTASH_REDIS_REST_URL || '';
  const token = env.KV_REST_API_TOKEN || env.UPSTASH_REDIS_REST_TOKEN || '';
  return url && token ? { url, token } : null;
}

async function redisCommand(cfg, cmd) {
  let lastError;
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      const res = await fetch(cfg.url, {
        method: 'POST',
        headers: { 'content-type': 'application/json', authorization: `Bearer ${cfg.token}` },
        body: JSON.stringify(cmd),
        signal: AbortSignal.timeout(10000)
      });
      if (!res.ok) {
        // Retry temporary server errors; configuration/auth errors need operator action.
        if (res.status >= 500 && attempt < 2) {
          await new Promise(resolve => setTimeout(resolve, 150 * (attempt + 1)));
          continue;
        }
        throw Error(`KV request failed (${res.status})`);
      }
      return await res.json();
    } catch (error) {
      lastError = error;
      if (error?.message?.startsWith('KV request failed (') || attempt === 2) throw error;
      await new Promise(resolve => setTimeout(resolve, 150 * (attempt + 1)));
    }
  }
  throw lastError || Error('KV request failed.');
}

let memory = { merchants: [], orders: [], webhooks: [], ledger: [] };

export function createStore(env = process.env) {
  const cfg = redisConfig(env);
  if (!cfg && env.NODE_ENV === 'production') throw Error('Persistent KV is required in production; refusing an in-memory payment state store.');
  let localTail = Promise.resolve();
  return {
    persistent: !!cfg,
    async exclusive(fn) {
      if (!cfg) {
        const prior = localTail; let unlock; localTail = new Promise(resolve => { unlock = resolve; });
        await prior; try { return await fn(); } finally { unlock(); }
      }
      const token = randomUUID(); let acquired = false;
      for (let i = 0; i < 50; i++) {
        const result = await redisCommand(cfg, ['SET', LOCK, token, 'NX', 'EX', 300]);
        if (result.result === 'OK') { acquired = true; break; }
        await new Promise(resolve => setTimeout(resolve, 100));
      }
      if (!acquired) throw Error('Payment state is busy; retry this request shortly.');
      try { return await fn(); }
      finally { await redisCommand(cfg, ['EVAL', "if redis.call('get',KEYS[1])==ARGV[1] then return redis.call('del',KEYS[1]) else return 0 end", 1, LOCK, token]); }
    },
    async load() {
      if (!cfg) return structuredClone(memory);
      const r = await redisCommand(cfg, ['GET', KEY]);
      const v = r.result ? JSON.parse(r.result) : null;
      if (v && Array.isArray(v.merchants) && Array.isArray(v.orders)) return { ...v, webhooks: Array.isArray(v.webhooks) ? v.webhooks : [], ledger: Array.isArray(v.ledger) ? v.ledger : [] };
      if (r.result) throw Error('Persistent payment state has an invalid format.');
      return { merchants: [], orders: [], webhooks: [], ledger: [] };
    },
    async save(state) {
      const plain = {
        merchants: [...state.merchants.values()],
        orders: [...state.orders.values()],
        webhooks: state.webhooks,
        ledger: state.ledger || []
      };
      if (!cfg) { memory = plain; return; }
      await redisCommand(cfg, ['SET', KEY, JSON.stringify(plain)]);
    }
  };
}
