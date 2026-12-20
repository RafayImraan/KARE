// Demo state store: Upstash/Vercel KV (free REST) when configured, else in-memory.
const KEY = 'kare:demo:state';

function redisConfig(env) {
  const url = env.KV_REST_API_URL || env.UPSTASH_REDIS_REST_URL || '';
  const token = env.KV_REST_API_TOKEN || env.UPSTASH_REDIS_REST_TOKEN || '';
  return url && token ? { url, token } : null;
}

async function redisCommand(cfg, cmd) {
  const res = await fetch(cfg.url, {
    method: 'POST',
    headers: { 'content-type': 'application/json', authorization: `Bearer ${cfg.token}` },
    body: JSON.stringify(cmd),
    signal: AbortSignal.timeout(10000)
  });
  if (!res.ok) throw Error(`KV request failed (${res.status})`);
  return res.json();
}

let memory = { merchants: [], orders: [], webhooks: [] };

export function createStore(env = process.env) {
  const cfg = redisConfig(env);
  return {
    persistent: !!cfg,
    async load() {
      if (!cfg) return structuredClone(memory);
      try {
        const r = await redisCommand(cfg, ['GET', KEY]);
        const v = r.result ? JSON.parse(r.result) : null;
        if (v && Array.isArray(v.merchants) && Array.isArray(v.orders)) return v;
      } catch (e) {
        console.error('KV load failed, using empty state:', e.message);
      }
      return { merchants: [], orders: [], webhooks: [] };
    },
    async save(state) {
      const plain = {
        merchants: [...state.merchants.values()],
        orders: [...state.orders.values()],
        webhooks: state.webhooks.slice(0, 50)
      };
      if (!cfg) { memory = plain; return; }
      try {
        await redisCommand(cfg, ['SET', KEY, JSON.stringify(plain)]);
      } catch (e) {
        console.error('KV save failed:', e.message);
        memory = plain;
      }
    }
  };
}
