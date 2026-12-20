// Vercel serverless entry: all /api/* requests handled here (same logic as local demo server).
import { createDemoApi } from '../server/demo-api.js';

let api;
function getApi() {
  if (!api) api = createDemoApi(process.env);
  return api;
}

export default async function handler(req, res) {
  try {
    let pathname = req.url || '/';
    const q = pathname.indexOf('?');
    if (q >= 0) pathname = pathname.slice(0, q);
    if (!pathname.startsWith('/api/')) pathname = '/api' + (pathname.startsWith('/') ? pathname : '/' + pathname);

    let raw = '';
    if (req.body !== undefined && req.body !== null) {
      raw = typeof req.body === 'string' ? req.body : JSON.stringify(req.body);
    } else if (req.method !== 'GET' && req.method !== 'HEAD') {
      for await (const chunk of req) { raw += chunk; if (Buffer.byteLength(raw) > 120000) { res.statusCode = 413; return res.end(JSON.stringify({ error: 'Request too large.' })); } }
    }

    const out = await getApi().handle({ method: req.method, pathname, body: raw, headers: req.headers || {} });
    res.statusCode = out.status;
    res.setHeader('content-type', 'application/json; charset=utf-8');
    res.setHeader('cache-control', 'no-store');
    res.setHeader('x-content-type-options', 'nosniff');
    return res.end(JSON.stringify(out.body));
  } catch (e) {
    res.statusCode = 400;
    res.setHeader('content-type', 'application/json; charset=utf-8');
    return res.end(JSON.stringify({ error: e.message || 'Bad request' }));
  }
}
