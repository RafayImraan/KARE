import { createDemoApi } from '../../server/demo-api.js';

const demo = createDemoApi(process.env);

export default async function handler(req, res) {
  try {
    const url = new URL(req.url || '/api/auth/session', `https://${req.headers.host || 'localhost'}`);
    const out = await demo.handle({
      method: req.method || 'GET',
      pathname: '/api/auth/session',
      body: req.body && typeof req.body === 'object' ? JSON.stringify(req.body) : (typeof req.body === 'string' ? req.body : ''),
      headers: req.headers || {},
      query: Object.fromEntries(url.searchParams)
    });
    res.status(out.status);
    for (const [name, value] of Object.entries(out.headers || {})) res.setHeader(name, value);
    res.setHeader('cache-control', 'no-store');
    res.setHeader('content-type', 'application/json; charset=utf-8');
    res.end(JSON.stringify(out.body));
  } catch (error) {
    console.error('[kare-auth-session]', error);
    res.status(500).setHeader('content-type', 'application/json; charset=utf-8');
    res.end(JSON.stringify({ error: 'Could not update merchant session.' }));
  }
}
