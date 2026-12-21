// Shared demo gateway API — used by local demo server and Vercel serverless functions.
import { randomBytes, randomUUID } from 'node:crypto';
import { signWebhook, verifyWebhook } from '../packages/kare-webhooks/index.js';
import { createSolverRelayer } from './solver-relayer.js';
import { createStore } from './store.js';

export const SOURCE_CHAINS = [
  'Meta Earth','Arbitrum','Ethereum','Tron','Base','Optimism','Polygon','BNB Chain','Avalanche','Solana','Bitcoin','TON','Linea','zkSync Era','Scroll','Blast','Mantle','Celo','Gnosis','Fantom','Cronos','Polygon zkEVM','Arbitrum Nova','Moonbeam','Aurora','opBNB','Zora','Mode','Manta Pacific','Berachain','Sei'
];
export const LOGIN_OPTIONS = ['Email magic link', 'ME Wallet', 'EVM Wallet', 'Tron Wallet'];
export const ASSETS = {
  'Meta Earth': ['MEC','USDT','USDC'],
  Arbitrum: ['USDC','ETH','USDT'],
  Ethereum: ['ETH','USDC','USDT'],
  Tron: ['USDT','TRX'],
  Base: ['ETH','USDC','USDT'],
  Optimism: ['ETH','USDC','USDT'],
  Polygon: ['POL','USDC','USDT'],
  'BNB Chain': ['BNB','USDC','USDT'],
  Avalanche: ['AVAX','USDC','USDT'],
  Solana: ['SOL','USDC','USDT'],
  Bitcoin: ['BTC'],
  TON: ['TON','USDT'],
  Linea: ['ETH','USDC','USDT'],
  'zkSync Era': ['ETH','USDC','USDT'],
  Scroll: ['ETH','USDC','USDT'],
  Blast: ['ETH','USDC','USDT'],
  Mantle: ['MNT','USDC','USDT'],
  Celo: ['CELO','USDC','USDT'],
  Gnosis: ['xDAI','USDC','USDT'],
  Fantom: ['FTM','USDC','USDT'],
  Cronos: ['CRO','USDC','USDT'],
  'Polygon zkEVM': ['ETH','USDC','USDT'],
  'Arbitrum Nova': ['ETH','USDC','USDT'],
  Moonbeam: ['GLMR','USDC','USDT'],
  Aurora: ['ETH','USDC','USDT'],
  opBNB: ['BNB','USDC','USDT'],
  Zora: ['ETH','USDC'],
  Mode: ['ETH','USDC','USDT'],
  'Manta Pacific': ['ETH','USDC','USDT'],
  Berachain: ['BERA','USDC'],
  Sei: ['SEI','USDC','USDT']
};
const DEFAULT_ME_RPC = 'https://beta-hub-8545.explorer-testnet.me';
const DEFAULT_ME_GENESIS = '0xbb89ccca061f6a5353393ae17c6ea1d66c3fd1e40aaac2ab3fe71e5afc09fd9a';

async function meRpc(rpcUrl, method, params) {
  const body = JSON.stringify({ jsonrpc: '2.0', id: 1, method, params });
  const res = await fetch(rpcUrl, { method: 'POST', headers: { 'content-type': 'application/json' }, body, signal: AbortSignal.timeout(15000) });
  const text = await res.text();
  let r; try { r = JSON.parse(text); } catch { throw Error('ME RPC bad response'); }
  if (!res.ok || r.error || !Object.hasOwn(r, 'result')) throw Error(r?.error?.message || 'ME RPC request failed.');
  return r.result;
}

async function verifyMeTxHash(txHash, rpcUrl = DEFAULT_ME_RPC, genesisExpected = DEFAULT_ME_GENESIS) {
  if (typeof txHash !== 'string' || !/^0x[0-9a-fA-F]{64}$/.test(txHash)) throw Error('Enter a valid ME testnet tx hash (0x + 64 hex chars).');
  const [chainId, genesis, receipt, tx] = await Promise.all([
    meRpc(rpcUrl, 'eth_chainId', []),
    meRpc(rpcUrl, 'eth_getBlockByNumber', ['0x0', false]),
    meRpc(rpcUrl, 'eth_getTransactionReceipt', [txHash]),
    meRpc(rpcUrl, 'eth_getTransactionByHash', [txHash])
  ]);
  if (BigInt(chainId) !== 400n) throw Error('RPC is not ME chain 400.');
  if ((genesis?.hash || '').toLowerCase() !== genesisExpected.toLowerCase()) throw Error('ME genesis hash mismatch.');
  if (!receipt) throw Error('Transaction not found on ME testnet.');
  if (receipt.status !== '0x1') throw Error('Transaction found but failed (status != success).');
  return {
    verified: true,
    chainId: 400,
    rpc: rpcUrl,
    txHash: txHash.toLowerCase(),
    blockNumber: receipt.blockNumber,
    from: tx?.from || null,
    to: tx?.to || null,
    value: tx?.value || null,
    status: 'success'
  };
}

const parseUnits = s => { if (typeof s !== 'string' || !/^(?:0|[1-9][0-9]{0,8})(?:\.[0-9]{1,6})?$/.test(s)) throw Error('Enter amount with up to 6 decimals.'); const [a, b = ''] = s.split('.'); const n = BigInt(a) * 1000000n + BigInt((b + '000000').slice(0, 6)); if (n === 0n) throw Error('Amount must be positive.'); return n; };
const fmt = n => { const a = n / 1000000n, b = (n % 1000000n).toString().padStart(6, '0').replace(/0+$/, ''); return a.toString() + (b ? '.' + b : ''); };
const pick = (arr, v) => arr.includes(v) ? v : null;
const text = (v, max) => typeof v === 'string' && v.trim() && v.trim().length <= max && !/[\x00-\x1f\x7f]/.test(v) ? v.trim() : null;
const addr = (v, chain) => { if (typeof v !== 'string') return null; const s = v.trim(); if (chain === 'Tron') return /^T[1-9A-HJ-NP-Za-km-z]{33}$/.test(s) ? s : null; return /^0x[0-9a-fA-F]{40}$/.test(s) ? s : null; };

function simulatedQuote({ fromChain, fromAsset, toChain, toAsset, amount }) {
  const amountIn = parseUnits(amount); const fee = (amountIn * 25n + 9999n) / 10000n;
  return { provider: 'simulated', fromChain, fromAsset, toChain, toAsset, amountOut: fmt(amountIn), amountIn: fmt(amountIn + fee), fee: fmt(fee), feeAsset: fromAsset, rate: '1:1 illustrative (not a live quote)', depositAddress: 'KARE-DEMO-DO-NOT-SEND-' + randomBytes(10).toString('hex').toUpperCase(), expiresAt: new Date(Date.now() + 15 * 60 * 1000).toISOString(), notice: 'Simulation only. Never send real funds.' };
}

export function createDemoApi(env = process.env) {
  const secret = env.KARE_WEBHOOK_SECRET || randomBytes(32).toString('hex');
  const solver = createSolverRelayer(env);
  const store = createStore(env);
  const ME_RPC = env.ME_RPC_URL || DEFAULT_ME_RPC;
  const ME_GENESIS = (env.ME_GENESIS_HASH || DEFAULT_ME_GENESIS).toLowerCase();

  async function emitPaidWebhook(state, o, settlement) {
    o.status = 'paid'; o.paidAt = o.paidAt || new Date().toISOString(); o.settlement = settlement;
    const event = { id: 'evt_' + randomUUID().replace(/-/g, ''), type: 'order.paid', createdAt: o.paidAt, data: { orderId: o.id, merchantId: o.merchantId, amount: o.amount, asset: o.payoutAsset, payoutChain: o.payoutChain, fromChain: o.fromChain, fromAsset: o.fromAsset, depositAddress: o.quote?.depositAddress || null, settlement } };
    const raw = JSON.stringify(event);
    const sig = signWebhook(raw, secret);
    const m = state.merchants.get(o.merchantId);
    // Built-in receiver check: verify signature in-process (works locally and on serverless).
    const verified = verifyWebhook(raw, sig, secret);
    const delivery = { delivered: verified, target: 'built-in-receiver', signature: sig, receiverStatus: verified ? 200 : 401 };
    if (m?.webhookUrl && /^https?:\/\//.test(m.webhookUrl)) {
      try {
        const out = await fetch(m.webhookUrl, { method: 'POST', headers: { 'content-type': 'application/json', 'kare-signature': sig, 'user-agent': 'Kare-Demo/0.1' }, body: raw, signal: AbortSignal.timeout(5000) });
        delivery.external = { url: m.webhookUrl, ok: out.ok, status: out.status };
      } catch (e) { delivery.external = { url: m.webhookUrl, ok: false, error: e.message }; }
    }
    o.lastWebhook = { eventId: event.id, signature: sig, delivery };
    state.webhooks.unshift({ event, delivery });
    if (state.webhooks.length > 50) state.webhooks.length = 50;
    return { ok: true, order: o, webhook: o.lastWebhook };
  }

  async function withState(fn) {
    const raw = await store.load();
    const state = {
      merchants: new Map((raw.merchants || []).map(m => [m.id, m])),
      orders: new Map((raw.orders || []).map(o => [o.id, o])),
      webhooks: raw.webhooks || []
    };
    const out = await fn(state);
    await store.save(state);
    return out;
  }

  // handle({method, pathname, body, headers, query}) -> {status, body}
  async function handle({ method, pathname, body = '', headers = {}, query = {} }) {
    const ok = (status, data) => ({ status, body: data });

    if (pathname === '/api/health' && method === 'GET') return ok(200, { ok: true, mode: solver.mode, sourceChains: SOURCE_CHAINS, meRpc: ME_RPC, relayer: solver.relayerAddress, depositAddress: solver.depositAddress });
    if (pathname === '/api/config' && method === 'GET') return ok(200, { mode: solver.mode, sourceChains: SOURCE_CHAINS, loginOptions: LOGIN_OPTIONS, assets: ASSETS, settlementChains: SOURCE_CHAINS, webhookEvent: 'order.paid', meRpc: ME_RPC, relayer: solver.relayerAddress, depositAddress: solver.depositAddress });

    if ((pathname === '/api/merchant/setup' || pathname === '/api/merchant-setup') && method === 'POST') {
      const b = JSON.parse(body || '{}');
      const login = pick(LOGIN_OPTIONS, b.login), name = text(b.name, 60), payoutChain = pick(SOURCE_CHAINS, b.payoutChain);
      const payoutAsset = text(b.payoutAsset, 24), payoutWallet = addr(b.payoutWallet, payoutChain), webhookUrl = text(b.webhookUrl, 300);
      const logo = typeof b.logo === 'string' ? b.logo : '';
      if (!login || !name || !payoutChain || !payoutAsset || !payoutWallet) return ok(400, { error: 'Complete merchant setup (login, name, payout chain/coin, payout wallet).' });
      if (logo && (logo.length > 100000 || !/^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/.test(logo))) return ok(400, { error: 'Logo must be PNG/JPEG/WebP under 100KB.' });
      if (webhookUrl && !/^https?:\/\//.test(webhookUrl)) return ok(400, { error: 'Webhook URL must be http(s).' });
      const m = { id: randomUUID(), login, name, payoutChain, payoutAsset, payoutWallet, webhookUrl: webhookUrl || '', logo, createdAt: new Date().toISOString(), verified: true, simulation: true };
      return withState(async state => { state.merchants.set(m.id, m); return ok(201, { merchant: { ...m, logo: m.logo ? '[set]' : '' }, notice: 'Setup saved. Wallet/email verification is simulated unless real auth is configured.' }); });
    }

    if (pathname === '/api/orders' && method === 'POST') {
      const b = JSON.parse(body || '{}');
      const amount = text(String(b.amount || ''), 20);
      const product = text(b.product || 'Order', 80);
      if (!amount) return ok(400, { error: 'Amount required.' });
      parseUnits(amount);
      return withState(async state => {
        const m = state.merchants.get(b.merchantId);
        if (!m) return ok(400, { error: 'Merchant and amount required.' });
        const order = { id: randomUUID(), merchantId: m.id, product, amount, amountAsset: m.payoutAsset, payoutChain: m.payoutChain, payoutAsset: m.payoutAsset, status: 'pending', createdAt: new Date().toISOString(), quote: null, sourceTxHash: null, sourceProof: null, fill: null, events: [] };
        state.orders.set(order.id, order);
        const payUrl = `/pay/g/${order.id}`;
        return ok(201, { order, checkoutUrl: payUrl, payUrl });
      });
    }

    if (((pathname.startsWith('/api/orders/') && pathname !== '/api/orders/confirm' && pathname !== '/api/orders/verify-me-tx' && method === 'GET') || ((pathname === '/api/order' || pathname === '/api/order-status') && (method === 'GET' || method === 'POST')))) {
      let id = pathname.startsWith('/api/orders/') ? pathname.split('/')[3] : (query.id || '');
      if (!id && method === 'POST') { try { id = JSON.parse(body||'{}').id || JSON.parse(body||'{}').orderId || ''; } catch {} }
      return withState(async state => {
        const o = state.orders.get(id);
        if (!o) return ok(404, { error: 'Order not found.' });
        const m = state.merchants.get(o.merchantId) || {};
        return ok(200, { order: { ...o, merchant: { id: m.id, name: m.name, payoutChain: m.payoutChain, payoutAsset: m.payoutAsset, payoutWallet: m.payoutWallet, logo: m.logo } }, assets: ASSETS, sourceChains: SOURCE_CHAINS });
      });
    }

    if ((pathname === '/api/quote') && method === 'POST') {
      const b = JSON.parse(body || '{}');
      const fromChain = pick(SOURCE_CHAINS, b.fromChain), fromAsset = text(b.fromAsset, 24);
      if (!fromChain || !fromAsset) return ok(400, { error: 'Select source chain and coin.' });
      const allowed = ASSETS[fromChain] || [];
      if (!allowed.includes(fromAsset)) return ok(400, { error: 'Selected asset not available for this source chain in demo.' });
      return withState(async state => {
        const o = state.orders.get(b.orderId);
        if (!o) return ok(404, { error: 'Order not found.' });
        let quote; let mode = solver.mode;
        if (fromChain === 'Meta Earth' && o.payoutChain === 'Meta Earth' && fromAsset === o.payoutAsset) {
          quote = simulatedQuote({ fromChain, fromAsset, toChain: o.payoutChain, toAsset: o.payoutAsset, amount: o.amount });
          quote = { ...quote, provider: 'same-chain-demo', label: 'Same-chain demo (no bridge needed)', simulated: false };
          mode = 'same-chain';
        } else {
          quote = await solver.quote({ fromChain, fromAsset, toChain: o.payoutChain, toAsset: o.payoutAsset, amount: o.amount });
          const intent = await solver.createIntent({ orderId: o.id, quote });
          quote.intentId = intent.id;
        }
        o.quote = quote; o.fromChain = fromChain; o.fromAsset = fromAsset; o.status = 'quoted';
        return ok(200, { orderId: o.id, mode, quote, merchantReceives: { amount: o.amount, asset: o.payoutAsset, chain: o.payoutChain }, kareFee: '0%' });
      });
    }

    if ((pathname === '/api/orders/confirm' || pathname === '/api/order-confirm') && method === 'POST') {
      const b = JSON.parse(body || '{}');
      return withState(async state => {
        const o = state.orders.get(b.orderId);
        if (!o || !o.quote) return ok(400, { error: 'Order/quote not found.' });
        if (o.status === 'paid') return ok(200, { ok: true, order: o, webhook: o.lastWebhook || null, notice: 'Already paid.' });
        if (o.quote?.provider === 'kare-solver-relayer') {
          const sourceTxHash = text(String(b.sourceTxHash || ''), 120);
          if (!sourceTxHash) return ok(400, { error: 'Paste the source chain deposit transaction hash after paying.' });
          if (o.sourceTxHash && o.sourceTxHash.toLowerCase() !== sourceTxHash.toLowerCase() && o.status === 'source_verified') return ok(400, { error: 'A different source tx hash was already submitted for this order.' });
          o.sourceTxHash = sourceTxHash;
          let sourceProof;
          try { sourceProof = await solver.verifySourceDeposit({ intentId: o.quote.intentId, order: o, sourceTxHash }); }
          catch (e) { o.status = 'verification_failed'; return ok(400, { error: 'Source deposit verification failed.', reason: e.message, order: o }); }
          const m = state.merchants.get(o.merchantId);
          let fill;
          try { fill = await solver.fillOnMe({ order: o, merchant: m, sourceProof }); }
          catch (e) { o.sourceProof = sourceProof; o.status = 'payout_failed'; return ok(502, { error: 'ME payout failed.', reason: e.message, sourceProof, order: o }); }
          o.sourceProof = sourceProof; o.fill = fill;
          if (fill.status === 'SUCCESS') {
            const out = await emitPaidWebhook(state, o, { provider: 'kare-solver-relayer', status: 'SUCCESS', sourceProof, fill });
            return ok(200, { ...out, notice: 'Source deposit verified and ME payout sent by relayer. Signed order.paid webhook emitted.' });
          }
          o.status = 'source_verified';
          return ok(202, { ok: false, order: o, sourceProof, fill, notice: fill.note || 'Source verified; payout pending relayer/config. Not marked paid.' });
        }
        const settlement = { provider: o.quote.provider || 'simulated', status: 'SUCCESS', txHash: 'SIMULATED-' + randomBytes(8).toString('hex'), note: 'Simulated same-chain confirmation. No on-chain transfer executed.' };
        const out = await emitPaidWebhook(state, o, settlement);
        return ok(200, { ...out, notice: 'Simulated settlement confirmed (no real transfer executed).' });
      });
    }

    if ((pathname === '/api/orders/verify-me-tx' || pathname === '/api/order-verify-me-tx') && method === 'POST') {
      const b = JSON.parse(body || '{}');
      return withState(async state => {
        const o = state.orders.get(b.orderId);
        if (!o) return ok(404, { error: 'Order not found.' });
        if (o.status === 'paid' && o?.settlement?.txHash?.toLowerCase() === String(b.txHash || '').toLowerCase()) return ok(200, { ok: true, order: o, webhook: o.lastWebhook || null, notice: 'Already verified.' });
        let proof;
        try { proof = await verifyMeTxHash(String(b.txHash || ''), ME_RPC, ME_GENESIS); }
        catch (e) { return ok(400, { error: 'ME RPC verification failed.', reason: e.message }); }
        const settlement = { provider: 'me-rpc', type: 'me_testnet_tx_verification', ...proof, note: 'Verified by ME RPC (chainId+genesis+receipt status). Amount/recipient matching to order requires manual check unless order was on-chain.' };
        const out = await emitPaidWebhook(state, o, settlement);
        return ok(200, { ...out, notice: 'ME testnet transaction verified by RPC. Signed order.paid webhook emitted.' });
      });
    }

    if ((pathname === '/api/webhooks/receiver' || pathname === '/api/webhooks-receiver') && method === 'POST') {
      const sig = headers['kare-signature'] || headers['Kare-Signature'];
      if (!verifyWebhook(body, sig, secret)) return ok(401, { error: 'Invalid signature' });
      let event; try { event = JSON.parse(body); } catch { return ok(400, { error: 'Bad JSON' }); }
      return ok(200, { received: true, eventId: event.id, type: event.type });
    }

    if ((pathname === '/api/webhooks/recent' || pathname === '/api/webhooks-recent') && method === 'GET') {
      return withState(async state => ok(200, { items: state.webhooks.slice(0, 10) }));
    }

    return ok(404, { error: 'Not found' });
  }

  return { handle, secret, mode: solver.mode, get relayerAddress() { return solver.relayerAddress; }, get depositAddress() { return solver.depositAddress; } };
}
