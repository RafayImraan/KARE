import test from 'node:test';
import assert from 'node:assert/strict';
import { Wallet } from 'ethers';
import { randomBytes, randomUUID } from 'node:crypto';
import { TronWeb } from 'tronweb';
import { createDemoApi } from '../server/demo-api.js';

async function withSupabaseUser(run, extraFetch = () => null) {
  const userId = randomUUID();
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async (url, options) => {
    if (String(url).endsWith('/auth/v1/user')) return new Response(JSON.stringify({ id: userId }), { status: 200, headers: { 'content-type': 'application/json' } });
    const response = await extraFetch(url, options);
    return response || originalFetch(url, options);
  };
  try { return await run(); } finally { globalThis.fetch = originalFetch; }
}
const headers = { authorization: 'Bearer ' + 'a'.repeat(32) };
function signedEvm(wallet, chain) {
  const message = `Kare merchant wallet verification\nwallet:${wallet.address}\nchain:${chain}\ntime:${new Date().toISOString()}\nnonce:0x${randomBytes(16).toString('hex')}`;
  return wallet.signMessage(message).then(signature => ({ kind: 'evm', message, signature }));
}

test('TronLink style signature verifies and cannot be replayed for merchant setup', async () => withSupabaseUser(async () => {
  const key = '0000000000000000000000000000000000000000000000000000000000000001';
  const tron = new TronWeb({ fullHost: 'https://nile.trongrid.io', privateKey: key });
  const address = tron.defaultAddress.base58;
  const message = `Kare merchant wallet verification\nwallet:${address}\nchain:Tron Nile\ntime:${new Date().toISOString()}\nnonce:0x${'b'.repeat(32)}`;
  const signature = tron.trx.signMessageV2(message, key);
  const api = createDemoApi({ SUPABASE_URL: 'https://auth.example', SUPABASE_PUBLISHABLE_KEY: 'sb_publishable_test_key_that_is_long_enough', TRON_API_BASE: 'https://nile.trongrid.io' });
  const request = () => api.handle({ method: 'POST', pathname: '/api/merchant-setup', headers, body: JSON.stringify({ login: 'Tron Nile wallet', name: 'Tron test merchant', payoutChain: 'Tron Nile', payoutAsset: 'USDT', payoutWallet: address, walletProof: { kind: 'tron', message, signature } }) });
  const first = await request();
  assert.equal(first.status, 201, JSON.stringify(first.body));
  assert.equal(first.body.merchant.verified, true);
  const replay = await request();
  assert.equal(replay.status, 409);
}));

test('checkout idempotency and configured one-time address pool reserve unique deposit addresses', async () => withSupabaseUser(async () => {
  const wallet = Wallet.createRandom();
  const proof = await signedEvm(wallet, 'Meta Earth');
  const env = { SUPABASE_URL: 'https://auth.example', SUPABASE_PUBLISHABLE_KEY: 'sb_publishable_test_key_that_is_long_enough', KARE_RATE_ARBITRUM_SEPOLIA_USDT_TO_META_EARTH_MEC: '1', KARE_SOLVER_EVM_DEPOSIT_ADDRESS: '0x3333333333333333333333333333333333333333', KARE_SOLVER_ARBITRUM_SEPOLIA_DEPOSIT_ADDRESSES: '0x4444444444444444444444444444444444444444,0x5555555555555555555555555555555555555555' };
  const api = createDemoApi(env);
  const merchantResponse = await api.handle({ method: 'POST', pathname: '/api/merchant-setup', headers, body: JSON.stringify({ login: 'Meta Earth wallet', name: 'Pool merchant', payoutChain: 'Meta Earth', payoutAsset: 'MEC', payoutWallet: wallet.address, walletProof: proof }) });
  assert.equal(merchantResponse.status, 201, JSON.stringify(merchantResponse.body));
  const merchant = merchantResponse.body;
  const create = (key, orderId) => api.handle({ method: 'POST', pathname: '/api/orders', headers: { authorization: `Bearer ${merchant.apiKey}`, 'idempotency-key': key }, body: JSON.stringify({ merchantId: merchant.merchant.id, amount: '1', orderId }) });
  const a = (await create('request-a', 'order-a')).body.order;
  const replay = await create('request-a', 'order-a');
  assert.equal(replay.body.order.id, a.id);
  assert.equal(replay.body.idempotentReplay, true);
  const b = (await create('request-b', 'order-b')).body.order;
  const quote = order => api.handle({ method: 'POST', pathname: '/api/quote', headers: {}, body: JSON.stringify({ orderId: order.id, fromChain: 'Arbitrum Sepolia', fromAsset: 'USDT' }) });
  const qa = await quote(a), qb = await quote(b);
  assert.equal(qa.status, 200, JSON.stringify(qa.body));
  assert.equal(qb.status, 200, JSON.stringify(qb.body));
  assert.equal(qa.body.quote.depositAddress, '0x4444444444444444444444444444444444444444');
  assert.equal(qb.body.quote.depositAddress, '0x5555555555555555555555555555555555555555');
}));

test('background EVM watcher confirms a matching source deposit and queues the intent', async () => {
  const token = '0x6666666666666666666666666666666666666666';
  const deposit = '0x7777777777777777777777777777777777777777';
  const txHash = '0x' + 'c'.repeat(64);
  let expectedAmount = 0n;
  const transferTopic = '0xddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef';
  const rpcReply = (method, params) => {
    if (method === 'eth_blockNumber') return { result: '0x64' };
    if (method === 'eth_chainId') return { result: '0x66eee' };
    if (method === 'eth_getTransactionByHash') return { result: { from: '0x8888888888888888888888888888888888888888', to: token, value: '0x0' } };
    if (method === 'eth_getTransactionReceipt') return { result: { status: '0x1', blockNumber: '0x60', transactionHash: txHash, logs: [{ address: token, topics: [transferTopic, '0x' + '8'.repeat(64), '0x' + deposit.slice(2).toLowerCase().padStart(64, '0')], data: '0x' + expectedAmount.toString(16), logIndex: '0x0' }] } };
    if (method === 'eth_getLogs') return { result: [{ address: token, topics: [transferTopic, '0x' + '8'.repeat(64), '0x' + deposit.slice(2).toLowerCase().padStart(64, '0')], data: '0x' + expectedAmount.toString(16), transactionHash: txHash, logIndex: '0x0' }] };
    return { result: null };
  };
  await withSupabaseUser(async () => {
    const wallet = Wallet.createRandom();
    const api = createDemoApi({ SUPABASE_URL: 'https://auth.example', SUPABASE_PUBLISHABLE_KEY: 'sb_publishable_test_key_that_is_long_enough', ARBITRUM_SEPOLIA_RPC_URL: 'http://fake-rpc', KARE_TOKEN_ARBITRUM_USDT: token, KARE_SOLVER_ARBITRUM_SEPOLIA_DEPOSIT_ADDRESSES: deposit, KARE_RATE_ARBITRUM_SEPOLIA_USDT_TO_META_EARTH_MEC: '1' });
    const merchantResponse = await api.handle({ method: 'POST', pathname: '/api/merchant-setup', headers, body: JSON.stringify({ login: 'Meta Earth wallet', name: 'Watcher merchant', payoutChain: 'Meta Earth', payoutAsset: 'MEC', payoutWallet: wallet.address, walletProof: await signedEvm(wallet, 'Meta Earth') }) });
    const merchant = merchantResponse.body;
    const created = await api.handle({ method: 'POST', pathname: '/api/orders', headers: { authorization: `Bearer ${merchant.apiKey}` }, body: JSON.stringify({ merchantId: merchant.merchant.id, amount: '1' }) });
    const order = created.body.order;
    const quote = await api.handle({ method: 'POST', pathname: '/api/quote', body: JSON.stringify({ orderId: order.id, fromChain: 'Arbitrum Sepolia', fromAsset: 'USDT' }) });
    expectedAmount = BigInt(quote.body.quote.amountIn.split('.')[0] || '0') * 1000000n + BigInt(((quote.body.quote.amountIn.split('.')[1] || '') + '000000').slice(0, 6));
    const worker = { authorization: 'Bearer kare-local-development-worker-token-rotate-for-shared-hosts' };
    const scan = await api.handle({ method: 'POST', pathname: '/api/deposits/scan', headers: worker });
    assert.equal(scan.status, 200, JSON.stringify(scan.body));
    assert.equal(scan.body.detected, 1);
    const state = await api.handle({ method: 'GET', pathname: '/api/orders/' + order.id });
    assert.equal(state.body.order.status, 'detected');
    assert.equal(state.body.order.intent.status, 'SOURCE_VERIFIED');
  }, async (url, options) => {
    if (String(url) !== 'http://fake-rpc') return null;
    const body = JSON.parse(options?.body || '{}');
    const rpc = rpcReply(body.method, body.params);
    return new Response(JSON.stringify({ jsonrpc: '2.0', id: body.id, ...rpc }), { status: 200, headers: { 'content-type': 'application/json' } });
  });
});
