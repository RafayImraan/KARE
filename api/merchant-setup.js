import {createDemoApi} from '../server/demo-api.js';
const demo = createDemoApi(process.env);

function json(res, status, body, extra={}) {
  res.status(status);
  for (const [k,v] of Object.entries(extra)) res.setHeader(k,v);
  res.setHeader('content-type','application/json; charset=utf-8');
  res.end(JSON.stringify(body));
}
async function readBody(req){
  if (req.body && typeof req.body === 'object') return JSON.stringify(req.body);
  if (typeof req.body === 'string') return req.body;
  const chunks=[]; for await (const c of req) chunks.push(c);
  return Buffer.concat(chunks).toString('utf8');
}

export default async function handler(req, res) {
  // Express-style rewrites put the original path in headers or req.url varies; normalize.
  const host = req.headers.host || 'localhost';
  const raw = req.url || '/';
  const url = new URL(raw.startsWith('http') ? raw : `https://${host}${raw}`);
  let pathname = url.pathname.replace(/\/$/, '') || '/';
  // /api/orders?id=... form support
  try {
    const body = ['POST','PUT','PATCH','DELETE'].includes(req.method||'GET') ? await readBody(req) : '';
    const out = await demo.handle({ method: req.method || 'GET', pathname, body, headers: req.headers || {}, query: Object.fromEntries(url.searchParams) });
    return json(res, out.status, out.body, out.headers);
  } catch (e) {
    console.error('[kare-api]', e);
    return json(res, 500, { error: 'Internal error' });
  }
}
