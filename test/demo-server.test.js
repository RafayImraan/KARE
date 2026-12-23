import test from 'node:test';
import assert from 'node:assert/strict';
import { createDemoServer } from '../server/demo-server.js';

test('demo server publishes the supported testnet routes and health config', async () => {
  const demo = await createDemoServer({});
  const addr = await demo.listen(0, '127.0.0.1');
  const base = `http://127.0.0.1:${addr.port}`;
  try {
    const configResponse = await fetch(base + '/api/config');
    const config = await configResponse.json();
    assert.equal(configResponse.status, 200);
    assert.deepEqual(config.sourceChains, ['Meta Earth', 'Arbitrum Sepolia', 'Tron Nile']);
    assert.equal(config.webhookEvent, 'payment.settled');
    assert.equal(config.depositAddressMode, 'shared-address');
    const health = await (await fetch(base + '/api/health')).json();
    assert.equal(health.ok, true);
    assert.equal(health.mode, 'solver-relayer-testnet');
  } finally { await demo.close(); }
});

test('merchant setup rejects unauthenticated requests', async () => {
  const demo = await createDemoServer({});
  const addr = await demo.listen(0, '127.0.0.1');
  try {
    const response = await fetch(`http://127.0.0.1:${addr.port}/api/merchant/setup`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ login: 'Meta Earth wallet', name: 'Shop', payoutChain: 'Meta Earth', payoutAsset: 'MEC', payoutWallet: '0x1111111111111111111111111111111111111111' }) });
    assert.equal(response.status, 401);
    assert.match((await response.json()).error, /sign in/i);
  } finally { await demo.close(); }
});
