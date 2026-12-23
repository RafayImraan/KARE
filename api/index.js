import { createDemoApi } from '../server/demo-api.js';

const demo = createDemoApi(process.env);

async function readBody(req) {
  if (req.body && typeof req.body === 'object') return JSON.stringify(req.body);
  if (typeof req.body === 'string') return req.body;
  const chunks = [];
  for await (const chunk of req) chunks.push(chunk);
  return Buffer.concat(chunks).toString('utf8');
}

export default async function handler(req, res) {
  try {
    const host = req.headers.host || 'localhost';
    const url = new URL(req.url || '/', `https://${host}`);
    const routedPath = url.searchParams.get('__kare_path');
    const pathname = routedPath
      ? `/api/${routedPath.replace(/^\/+|\/+$/g, '')}`
      : url.pathname.replace(/\/$/, '') || '/';
    const query = Object.fromEntries(url.searchParams);
    delete query.__kare_path;
    const body = ['POST', 'PUT', 'PATCH', 'DELETE'].includes(req.method || 'GET') ? await readBody(req) : '';
    const out = await demo.handle({
      method: req.method || 'GET',
      pathname,
      body,
      headers: req.headers || {},
      query
    });
    res.status(out.status);
    for (const [name, value] of Object.entries(out.headers || {})) res.setHeader(name, value);
    res.setHeader('content-type', 'application/json; charset=utf-8');
    res.end(JSON.stringify(out.body));
  } catch (error) {
    console.error('[kare-api]', error);
    res.status(500).json({ error: 'Internal error' });
  }
}
