import { createDemoApi } from '../server/demo-api.js';

const demo = createDemoApi(process.env);

export default async function handler(req, res) {
  try {
    const url = new URL(req.url || '/api/ledger', `https://${req.headers.host || 'localhost'}`);
    const out = await demo.handle({
      method: req.method || 'GET',
      pathname: '/api/ledger',
      headers: req.headers || {},
      query: Object.fromEntries(url.searchParams)
    });
    res.status(out.status);
    res.setHeader('content-type', 'application/json; charset=utf-8');
    res.end(JSON.stringify(out.body));
  } catch (error) {
    console.error('[kare-ledger]', error);
    res.status(500).json({ error: 'Internal error' });
  }
}
